import { type User, type InsertUser } from "@shared/schema";
import { randomUUID } from "crypto";
import { mkdir, readFile, writeFile } from "fs/promises";
import path from "path";

export type ProjectFile = {
  content: string;
  language: string;
};

export type ProjectData = {
  id: string;
  userId: string;
  name: string;
  files: Record<string, ProjectFile>;
  createdAt: string;
  updatedAt: string;
};

export type DashboardHistoryItem = {
  id: string;
  name: string;
  type: string;
  date: string;
  status: "Completed" | "In Progress";
};

export type DashboardData = {
  profile: {
    name: string;
    email: string;
  };
  stats: {
    totalProjects: number;
    aiGenerations: number;
  };
  history: DashboardHistoryItem[];
};

export type ChatMessageData = {
  id: string;
  role: "user" | "assistant";
  content: string;
  timestamp: string;
  model?: string;
};

type PersistedUserData = {
  users: User[];
  dashboards: Record<string, DashboardData>;
  chats: Record<string, ChatMessageData[]>;
  authTokens: Record<string, string>;
  projects: ProjectData[];
};

export interface IStorage {
  getUser(id: string): Promise<User | undefined>;
  getUserByUsername(username: string): Promise<User | undefined>;
  getAnyUser(): Promise<User | undefined>;
  getUserByAuthToken(token: string): Promise<User | undefined>;
  createUser(user: InsertUser): Promise<User>;
  updateUserPassword(userId: string, password: string): Promise<User | undefined>;
  createAuthToken(userId: string): Promise<string>;
  revokeAuthToken(token: string): Promise<void>;
  getDashboardData(userId: string, username: string): Promise<DashboardData>;
  getChatMessages(userId: string): Promise<ChatMessageData[]>;
  appendChatMessage(userId: string, message: ChatMessageData): Promise<void>;
  clearChatMessages(userId: string): Promise<void>;
  incrementAIGenerationCount(userId: string, username: string): Promise<void>;
  // Project CRUD
  createProject(userId: string, name: string, files: Record<string, ProjectFile>): Promise<ProjectData>;
  getProjectsByUser(userId: string): Promise<ProjectData[]>;
  getProject(projectId: string): Promise<ProjectData | undefined>;
  updateProjectFiles(projectId: string, files: Record<string, ProjectFile>): Promise<ProjectData | undefined>;
  deleteProject(projectId: string): Promise<boolean>;
  renameProject(projectId: string, name: string): Promise<ProjectData | undefined>;
}

export class FileStorage implements IStorage {
  private users: Map<string, User>;
  private dashboards: Map<string, DashboardData>;
  private chats: Map<string, ChatMessageData[]>;
  private authTokens: Map<string, string>;
  private projects: Map<string, ProjectData>;
  private readonly filePath: string;
  private readonly loadPromise: Promise<void>;
  private writeQueue: Promise<void>;

  constructor(filePath = path.resolve(process.cwd(), "data", "users.json")) {
    this.filePath = filePath;
    this.users = new Map();
    this.dashboards = new Map();
    this.chats = new Map();
    this.authTokens = new Map();
    this.projects = new Map();
    this.writeQueue = Promise.resolve();
    this.loadPromise = this.loadFromDisk();
  }

  private buildDefaultDashboard(username: string): DashboardData {
    return {
      profile: {
        name: username,
        email: `${username}@synapse.local`,
      },
      stats: {
        totalProjects: 0,
        aiGenerations: 0,
      },
      history: [],
    };
  }

  private async loadFromDisk(): Promise<void> {
    const dataDir = path.dirname(this.filePath);
    await mkdir(dataDir, { recursive: true });

    try {
      const raw = await readFile(this.filePath, "utf-8");
      const parsed = JSON.parse(raw) as Partial<PersistedUserData>;
      const users = Array.isArray(parsed.users) ? parsed.users : [];
      const dashboards = parsed.dashboards ?? {};
      const chats = parsed.chats ?? {};
      const authTokens = parsed.authTokens ?? {};
      const projects = Array.isArray(parsed.projects) ? parsed.projects : [];
      this.users = new Map(users.map((user) => [user.id, user]));
      this.dashboards = new Map(Object.entries(dashboards));
      this.chats = new Map(Object.entries(chats));
      this.authTokens = new Map(Object.entries(authTokens));
      this.projects = new Map(projects.map((p) => [p.id, p]));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") {
        await this.persistToDisk();
        return;
      }

      throw new Error(`Failed to initialize file storage: ${(error as Error).message}`);
    }
  }

  private async persistToDisk(): Promise<void> {
    const payload: PersistedUserData = {
      users: Array.from(this.users.values()),
      dashboards: Object.fromEntries(this.dashboards.entries()),
      chats: Object.fromEntries(this.chats.entries()),
      authTokens: Object.fromEntries(this.authTokens.entries()),
      projects: Array.from(this.projects.values()),
    };

    const serialized = JSON.stringify(payload, null, 2);

    // Serialize writes to avoid race conditions from concurrent requests.
    this.writeQueue = this.writeQueue.then(() =>
      writeFile(this.filePath, serialized, "utf-8"),
    );

    await this.writeQueue;
  }

  private async ensureLoaded(): Promise<void> {
    await this.loadPromise;
  }

  async getUser(id: string): Promise<User | undefined> {
    await this.ensureLoaded();
    return this.users.get(id);
  }

  async getUserByUsername(username: string): Promise<User | undefined> {
    await this.ensureLoaded();
    return Array.from(this.users.values()).find(
      (user) => user.username === username,
    );
  }

  async getAnyUser(): Promise<User | undefined> {
    await this.ensureLoaded();
    return this.users.values().next().value;
  }

  async getUserByAuthToken(token: string): Promise<User | undefined> {
    await this.ensureLoaded();
    const userId = this.authTokens.get(token);
    if (!userId) {
      return undefined;
    }

    return this.users.get(userId);
  }

  async createUser(insertUser: InsertUser): Promise<User> {
    await this.ensureLoaded();
    const id = randomUUID();
    const user: User = { ...insertUser, id };
    this.users.set(id, user);
    this.dashboards.set(id, this.buildDefaultDashboard(user.username));
    this.chats.set(id, []);
    await this.persistToDisk();
    return user;
  }

  async updateUserPassword(userId: string, password: string): Promise<User | undefined> {
    await this.ensureLoaded();
    const existing = this.users.get(userId);
    if (!existing) {
      return undefined;
    }

    const updated: User = {
      ...existing,
      password,
    };

    this.users.set(userId, updated);
    await this.persistToDisk();
    return updated;
  }

  async createAuthToken(userId: string): Promise<string> {
    await this.ensureLoaded();
    const token = randomUUID().replace(/-/g, "") + randomUUID().replace(/-/g, "");
    this.authTokens.set(token, userId);
    await this.persistToDisk();
    return token;
  }

  async revokeAuthToken(token: string): Promise<void> {
    await this.ensureLoaded();
    if (!this.authTokens.has(token)) {
      return;
    }

    this.authTokens.delete(token);
    await this.persistToDisk();
  }

  async getDashboardData(userId: string, username: string): Promise<DashboardData> {
    await this.ensureLoaded();

    // Compute real stats from projects
    const userProjects = Array.from(this.projects.values())
      .filter((p) => p.userId === userId);

    const totalProjects = userProjects.length;

    // Build history from the most recent 10 projects
    const sortedProjects = [...userProjects]
      .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
      .slice(0, 10);

    const history: DashboardHistoryItem[] = sortedProjects.map((p) => {
      const updatedDate = new Date(p.updatedAt);
      const now = new Date();
      const diffMs = now.getTime() - updatedDate.getTime();
      const diffMins = Math.floor(diffMs / 60000);
      const diffHours = Math.floor(diffMins / 60);
      const diffDays = Math.floor(diffHours / 24);

      let dateStr: string;
      if (diffMins < 1) {
        dateStr = "Just now";
      } else if (diffMins < 60) {
        dateStr = `${diffMins}m ago`;
      } else if (diffHours < 24) {
        dateStr = `${diffHours}h ago`;
      } else if (diffDays < 7) {
        dateStr = `${diffDays}d ago`;
      } else {
        dateStr = updatedDate.toLocaleDateString("en-US", { month: "short", day: "numeric" });
      }

      const fileCount = Object.keys(p.files).length;

      return {
        id: p.id,
        name: p.name,
        type: `${fileCount} file${fileCount !== 1 ? "s" : ""}`,
        date: dateStr,
        status: "Completed" as const,
      };
    });

    // Get aiGenerations from existing dashboard data (or 0)
    const existing = this.dashboards.get(userId);
    const aiGenerations = existing?.stats.aiGenerations ?? 0;

    const dashboardData: DashboardData = {
      profile: {
        name: username,
        email: existing?.profile.email || `${username}@synapse.local`,
      },
      stats: {
        totalProjects,
        aiGenerations,
      },
      history,
    };

    // Persist the updated dashboard
    this.dashboards.set(userId, dashboardData);
    await this.persistToDisk();
    return dashboardData;
  }

  async getChatMessages(userId: string): Promise<ChatMessageData[]> {
    await this.ensureLoaded();
    const messages = this.chats.get(userId);
    return messages ? [...messages] : [];
  }

  async appendChatMessage(userId: string, message: ChatMessageData): Promise<void> {
    await this.ensureLoaded();
    const existing = this.chats.get(userId) ?? [];
    const next = [...existing, message].slice(-200);
    this.chats.set(userId, next);
    await this.persistToDisk();
  }

  async clearChatMessages(userId: string): Promise<void> {
    await this.ensureLoaded();
    this.chats.set(userId, []);
    await this.persistToDisk();
  }

  async incrementAIGenerationCount(userId: string, username: string): Promise<void> {
    await this.ensureLoaded();
    const existing = this.dashboards.get(userId);
    const aiGenerations = (existing?.stats.aiGenerations ?? 0) + 1;

    this.dashboards.set(userId, {
      ...(existing || this.buildDefaultDashboard(username)),
      stats: {
        ...(existing?.stats || { totalProjects: 0 }),
        aiGenerations,
      },
    });

    await this.persistToDisk();
  }

  // ─── Project CRUD ──────────────────────────────────────────────

  async createProject(
    userId: string,
    name: string,
    files: Record<string, ProjectFile>,
  ): Promise<ProjectData> {
    await this.ensureLoaded();
    const now = new Date().toISOString();
    const project: ProjectData = {
      id: randomUUID(),
      userId,
      name,
      files,
      createdAt: now,
      updatedAt: now,
    };
    this.projects.set(project.id, project);
    await this.persistToDisk();
    return project;
  }

  async getProjectsByUser(userId: string): Promise<ProjectData[]> {
    await this.ensureLoaded();
    return Array.from(this.projects.values())
      .filter((p) => p.userId === userId)
      .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
  }

  async getProject(projectId: string): Promise<ProjectData | undefined> {
    await this.ensureLoaded();
    return this.projects.get(projectId);
  }

  async updateProjectFiles(
    projectId: string,
    files: Record<string, ProjectFile>,
  ): Promise<ProjectData | undefined> {
    await this.ensureLoaded();
    const project = this.projects.get(projectId);
    if (!project) {
      return undefined;
    }

    const updated: ProjectData = {
      ...project,
      files,
      updatedAt: new Date().toISOString(),
    };
    this.projects.set(projectId, updated);
    await this.persistToDisk();
    return updated;
  }

  async deleteProject(projectId: string): Promise<boolean> {
    await this.ensureLoaded();
    if (!this.projects.has(projectId)) {
      return false;
    }

    this.projects.delete(projectId);
    await this.persistToDisk();
    return true;
  }

  async renameProject(projectId: string, name: string): Promise<ProjectData | undefined> {
    await this.ensureLoaded();
    const project = this.projects.get(projectId);
    if (!project) {
      return undefined;
    }

    const updated: ProjectData = {
      ...project,
      name,
      updatedAt: new Date().toISOString(),
    };
    this.projects.set(projectId, updated);
    await this.persistToDisk();
    return updated;
  }
}

export const storage = new FileStorage();
