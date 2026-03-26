import type { Express, Request, Response } from "express";
import { createServer, type Server } from "http";
import { scryptSync, randomBytes, timingSafeEqual } from "crypto";
import { z } from "zod";
import { storage } from "./storage";
import { generateWithFailover } from "./aiGateway";

const authSchema = z.object({
  username: z.string().trim().min(3).max(120),
  password: z.string().min(8).max(128),
});

const forgotPasswordSchema = z.object({
  username: z.string().trim().min(3).max(120),
  newPassword: z.string().min(8).max(128),
});

const socialSigninSchema = z.object({
  provider: z.enum(["google", "github"]),
  deviceId: z.string().trim().min(8).max(120),
});

const chatSchema = z.object({
  message: z.string().trim().min(1).max(4000),
  model: z.string().trim().min(1).max(100).optional(),
});

type EditorChange = {
  path: string;
  language: "typescript" | "css" | "json" | "markdown";
  content: string;
  action: "create" | "update";
};

function toPascalCase(input: string): string {
  const words = input
    .replace(/[^a-zA-Z0-9\s]/g, " ")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 4);

  if (words.length === 0) {
    return "GeneratedSection";
  }

  return words
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join("");
}

function buildEditorChanges(userPrompt: string, aiText: string): EditorChange[] {
  const componentName = `${toPascalCase(userPrompt)}Section`;
  const componentPath = `src/components/${componentName}.tsx`;

  const componentContent = `export default function ${componentName}() {
  return (
    <section className=\"rounded-xl border border-[hsl(240,5%,16%)] bg-[hsl(240,10%,7%)] p-6\">\n      <h2 className=\"text-2xl font-semibold text-foreground\">${componentName}</h2>\n      <p className=\"mt-3 text-sm text-muted-foreground\">Generated from prompt: ${userPrompt.replace(/`/g, "")}</p>\n      <p className=\"mt-2 text-xs text-muted-foreground/70\">AI summary: ${aiText
        .replace(/\s+/g, " ")
        .slice(0, 220)
        .replace(/`/g, "")}</p>\n    </section>
  );
}
`;

  const homeContent = `import ${componentName} from \"../components/${componentName}\";

export default function Home() {
  return (
    <main className=\"space-y-6 p-6\">\n      <${componentName} />\n    </main>
  );
}
`;

  return [
    {
      path: componentPath,
      language: "typescript",
      content: componentContent,
      action: "create",
    },
    {
      path: "src/pages/Home.tsx",
      language: "typescript",
      content: homeContent,
      action: "update",
    },
  ];
}

function hashPassword(password: string) {
  const salt = randomBytes(16).toString("hex");
  const hash = scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${hash}`;
}

function verifyPassword(password: string, storedHash: string) {
  const [salt, key] = storedHash.split(":");
  if (!salt || !key) {
    return false;
  }

  const attemptedKey = scryptSync(password, salt, 64);
  const storedKey = Buffer.from(key, "hex");

  if (attemptedKey.length !== storedKey.length) {
    return false;
  }

  return timingSafeEqual(attemptedKey, storedKey);
}

function extractBearerToken(req: Request): string | null {
  const authorization = req.headers.authorization;
  if (!authorization) {
    return null;
  }

  const [scheme, token] = authorization.split(" ");
  if (scheme?.toLowerCase() !== "bearer" || !token) {
    return null;
  }

  return token;
}

async function resolveAuthenticatedUser(req: Request): Promise<{ id: string; username: string } | null> {
  const token = extractBearerToken(req);
  if (!token) {
    return null;
  }

  const user = await storage.getUserByAuthToken(token);
  if (!user) {
    return null;
  }

  return {
    id: user.id,
    username: user.username,
  };
}

async function requireAuth(req: Request, res: Response): Promise<{ id: string; username: string } | null> {
  const user = await resolveAuthenticatedUser(req);
  if (!user) {
    res.status(401).json({ message: "Unauthorized" });
    return null;
  }

  return user;
}

export async function registerRoutes(
  httpServer: Server,
  app: Express
): Promise<Server> {
  async function fetchWithTimeout(url: string, timeoutMs: number, init?: RequestInit): Promise<globalThis.Response> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);

    try {
      return await fetch(url, {
        ...init,
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timeout);
    }
  }

  function normalizeUrl(input: string): URL {
    const trimmed = input.trim();
    if (!trimmed) {
      throw new Error("URL is required");
    }

    const withProtocol = /^https?:\/\//i.test(trimmed)
      ? trimmed
      : `https://${trimmed}`;

    const parsed = new URL(withProtocol);
    if (!parsed.hostname) {
      throw new Error("Invalid URL format");
    }

    if (!["http:", "https:"].includes(parsed.protocol)) {
      throw new Error("Only HTTP/HTTPS URLs are supported");
    }

    return parsed;
  }

  function ensureHtmlDocument(raw: string): string {
    const text = raw.trim();
    if (!text) {
      return "<!doctype html><html><head><meta charset=\"UTF-8\" /></head><body><p>Empty response from source website.</p></body></html>";
    }

    if (/<!doctype html|<html[\s>]/i.test(text)) {
      return text;
    }

    // Some free proxy sources return plain text/markdown. Wrap it for preview/editing.
    const escaped = text
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");

    return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Cloned Content</title>
    <style>
      body { margin: 0; padding: 24px; font-family: system-ui, sans-serif; background: #0b1020; color: #e5e7eb; }
      pre { white-space: pre-wrap; word-break: break-word; line-height: 1.5; }
    </style>
  </head>
  <body>
    <h1>Cloned Text Snapshot</h1>
    <pre>${escaped}</pre>
  </body>
</html>`;
  }

  function sanitizeAndNormalizeHtml(html: string, sourceUrl: URL): string {
    let output = html;

    // Remove script tags for safety.
    output = output.replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, "<!-- script removed -->");

    // Remove CSP to avoid blocking local rendering.
    output = output.replace(/<meta[^>]+http-equiv=["']Content-Security-Policy["'][^>]*>/gi, "");

    // Inject/replace base tag so relative assets resolve correctly.
    const baseHref = sourceUrl.href;
    if (/<base\b[^>]*>/i.test(output)) {
      output = output.replace(/<base\b[^>]*>/i, `<base href="${baseHref}">`);
    } else if (/<head[^>]*>/i.test(output)) {
      output = output.replace(/<head([^>]*)>/i, `<head$1>\n  <base href="${baseHref}">`);
    } else {
      output = `<!doctype html><html><head><base href="${baseHref}"></head><body>${output}</body></html>`;
    }

    return `<!-- Cloned from: ${sourceUrl.href} by Synapse Builder -->\n${output}`;
  }

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true });
  });

  app.post("/api/auth/signup", async (req, res) => {
    const parsed = authSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: "Invalid request payload" });
    }

    const { username, password } = parsed.data;
    const existingUser = await storage.getUserByUsername(username);
    if (existingUser) {
      return res.status(409).json({ message: "Username already exists" });
    }

    const createdUser = await storage.createUser({
      username,
      password: hashPassword(password),
    });

    const token = await storage.createAuthToken(createdUser.id);

    return res.status(201).json({
      token,
      user: {
        id: createdUser.id,
        username: createdUser.username,
      },
    });
  });

  app.post("/api/auth/signin", async (req, res) => {
    const parsed = authSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: "Invalid username or password" });
    }

    const { username, password } = parsed.data;
    const user = await storage.getUserByUsername(username);
    if (!user || !verifyPassword(password, user.password)) {
      return res.status(401).json({ message: "Invalid username or password" });
    }

    const token = await storage.createAuthToken(user.id);

    return res.json({
      token,
      user: {
        id: user.id,
        username: user.username,
      },
    });
  });

  app.post("/api/auth/signout", async (req, res) => {
    const token = extractBearerToken(req);
    if (token) {
      await storage.revokeAuthToken(token);
    }
    return res.status(204).send();
  });

  app.post("/api/auth/forgot-password", async (req, res) => {
    const parsed = forgotPasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: "Invalid request payload" });
    }

    const { username, newPassword } = parsed.data;
    const user = await storage.getUserByUsername(username);

    if (user) {
      await storage.updateUserPassword(user.id, hashPassword(newPassword));
    }

    // Return the same response regardless of user existence.
    return res.json({ message: "If the account exists, the password has been reset." });
  });

  app.post("/api/auth/social-signin", async (req, res) => {
    const parsed = socialSigninSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: "Invalid request payload" });
    }

    const { provider, deviceId } = parsed.data;
    const normalizedDeviceId = deviceId.replace(/[^a-zA-Z0-9_-]/g, "").toLowerCase().slice(0, 24);
    const username = `${provider}_${normalizedDeviceId}`;

    let user = await storage.getUserByUsername(username);
    if (!user) {
      user = await storage.createUser({
        username,
        password: hashPassword(randomBytes(24).toString("hex")),
      });
    }

    const token = await storage.createAuthToken(user.id);

    return res.json({
      token,
      provider,
      user: {
        id: user.id,
        username: user.username,
      },
    });
  });

  app.get("/api/auth/session", async (req, res) => {
    const user = await requireAuth(req, res);
    if (!user) {
      return;
    }

    return res.json({
      user: {
        id: user.id,
        username: user.username,
      },
    });
  });

  app.get("/api/dashboard", async (req, res) => {
    const user = await requireAuth(req, res);
    if (!user) {
      return;
    }

    const dashboardData = await storage.getDashboardData(user.id, user.username);
    return res.json(dashboardData);
  });

  app.post("/api/chat", async (req, res) => {
    const user = await requireAuth(req, res);
    if (!user) {
      return;
    }

    const parsed = chatSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: "Invalid message payload" });
    }

    const { message, model = "gemini-flash-latest" } = parsed.data;
    const userMessage = {
      id: randomBytes(8).toString("hex"),
      role: "user" as const,
      content: message,
      model,
      timestamp: new Date().toLocaleTimeString("en-US", {
        hour: "numeric",
        minute: "2-digit",
      }),
    };

    await storage.appendChatMessage(user.id, userMessage);

    const history = await storage.getChatMessages(user.id);
    let responseText: string;
    let responseModel = model;

    try {
      const aiResult = await generateWithFailover({
        model,
        username: user.username,
        history: history.map((entry) => ({
          role: entry.role,
          content: entry.content,
        })),
      });
      responseText = aiResult.text;
      responseModel = `${aiResult.provider}:${aiResult.model}`;
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : "Unknown AI provider error";
      return res.status(502).json({ message: `AI providers failed: ${errorMessage}` });
    }

    const assistantMessage = {
      id: randomBytes(8).toString("hex"),
      role: "assistant" as const,
      content: responseText,
      model: responseModel,
      timestamp: new Date().toLocaleTimeString("en-US", {
        hour: "numeric",
        minute: "2-digit",
      }),
    };

    await storage.appendChatMessage(user.id, assistantMessage);
    await storage.incrementAIGenerationCount(user.id, user.username);

    const editorChanges = buildEditorChanges(message, responseText);

    return res.json({
      message: assistantMessage,
      editorChanges,
    });
  });

  app.get("/api/chat/history", async (req, res) => {
    const user = await requireAuth(req, res);
    if (!user) {
      return;
    }
    const messages = await storage.getChatMessages(user.id);
    return res.json({ messages });
  });

  app.delete("/api/chat/history", async (req, res) => {
    const user = await requireAuth(req, res);
    if (!user) {
      return;
    }
    await storage.clearChatMessages(user.id);
    return res.status(204).send();
  });

  // ─── Project Routes ──────────────────────────────────────────

  const createProjectSchema = z.object({
    name: z.string().trim().min(1).max(200).optional(),
    template: z.enum(["blank", "react"]).optional(),
  });

  const updateFilesSchema = z.object({
    files: z.record(
      z.string(),
      z.object({
        content: z.string(),
        language: z.string(),
      }),
    ),
  });

  const renameProjectSchema = z.object({
    name: z.string().trim().min(1).max(200),
  });

  const REACT_TEMPLATE_FILES: Record<string, { content: string; language: string }> = {
    "src/App.tsx": {
      language: "typescript",
      content: `import { BrowserRouter, Routes, Route } from 'react-router-dom';
import Home from './pages/Home';
import About from './pages/About';
import Navbar from './components/Navbar';

export default function App() {
  return (
    <BrowserRouter>
      <div className="min-h-screen bg-slate-950 text-white">
        <Navbar />
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/about" element={<About />} />
        </Routes>
      </div>
    </BrowserRouter>
  );
}`,
    },
    "src/components/Hero.tsx": {
      language: "typescript",
      content: `import { motion } from 'framer-motion';
import { ArrowRight, Sparkles } from 'lucide-react';

export default function Hero() {
  return (
    <section className="relative py-32 overflow-hidden">
      <div className="absolute inset-0 bg-linear-to-b from-primary/10 to-transparent" />
      
      <div className="container mx-auto px-4 relative z-10">
        <motion.div
          initial={{ opacity: 0, y: 30 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.8 }}
          className="text-center max-w-4xl mx-auto"
        >
          <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full border border-primary/30 bg-primary/10 mb-8">
            <Sparkles className="w-4 h-4 text-primary" />
            <span className="text-sm font-medium">Now in Beta</span>
          </div>

          <h1 className="text-6xl md:text-8xl font-bold tracking-tight mb-8">
            Build Faster.
            <br />
            <span className="text-transparent bg-clip-text bg-linear-to-r from-orange-400 to-amber-300">
              Ship Smarter.
            </span>
          </h1>
          
          <p className="text-xl text-muted-foreground mb-12 max-w-2xl mx-auto">
            The next-generation platform for building 
            modern web applications with AI assistance.
          </p>

          <div className="flex items-center justify-center gap-4">
            <button className="px-8 py-4 bg-primary text-white rounded-xl font-semibold hover:bg-primary/90 transition-colors flex items-center gap-2">
              Get Started
              <ArrowRight className="w-5 h-5" />
            </button>
          </div>
        </motion.div>
      </div>
    </section>
  );
}`,
    },
    "src/components/Navbar.tsx": {
      language: "typescript",
      content: `import { useState } from 'react';
import { Menu, X, Sparkles } from 'lucide-react';

export default function Navbar() {
  const [isOpen, setIsOpen] = useState(false);

  return (
    <header className="sticky top-0 z-50 backdrop-blur-xl border-b border-white/10">
      <div className="container mx-auto px-4 h-16 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Sparkles className="w-5 h-5 text-primary" />
          <span className="font-bold text-lg">MyApp</span>
        </div>

        <nav className="hidden md:flex items-center gap-8">
          <a href="#" className="text-sm hover:text-primary transition-colors">Features</a>
          <a href="#" className="text-sm hover:text-primary transition-colors">Pricing</a>
          <a href="#" className="text-sm hover:text-primary transition-colors">Docs</a>
        </nav>

        <button className="px-4 py-2 bg-primary rounded-lg text-sm font-medium">
          Sign Up
        </button>
      </div>
    </header>
  );
}`,
    },
    "src/pages/Home.tsx": {
      language: "typescript",
      content: `import Hero from '../components/Hero';

export default function Home() {
  return (
    <main>
      <Hero />
    </main>
  );
}`,
    },
    "src/main.tsx": {
      language: "typescript",
      content: `import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);`,
    },
    "src/index.css": {
      language: "css",
      content: `@import "tailwindcss";

:root {
  --background: 240 10% 4%;
  --foreground: 20 10% 98%;
  --primary: 25 80% 60%;
  --primary-foreground: 210 40% 98%;
  --card: 240 10% 6%;
  --card-foreground: 20 10% 98%;
  --muted: 240 5% 15%;
  --muted-foreground: 240 5% 65%;
  --border: 240 5% 15%;
}

body {
  font-family: 'Inter', sans-serif;
  background: hsl(var(--background));
  color: hsl(var(--foreground));
  margin: 0;
}`,
    },
    "package.json": {
      language: "json",
      content: `{
  "name": "my-project",
  "version": "1.0.0",
  "type": "module",
  "scripts": {
    "dev": "vite",
    "build": "tsc && vite build",
    "preview": "vite preview"
  },
  "dependencies": {
    "react": "^19.0.0",
    "react-dom": "^19.0.0",
    "react-router-dom": "^7.0.0",
    "framer-motion": "^12.0.0",
    "lucide-react": "^0.450.0"
  },
  "devDependencies": {
    "@types/react": "^19.0.0",
    "@vitejs/plugin-react": "^4.3.0",
    "tailwindcss": "^4.0.0",
    "typescript": "^5.6.0",
    "vite": "^6.0.0"
  }
}`,
    },
    "vite.config.ts": {
      language: "typescript",
      content: `import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  server: {
    port: 3000,
    open: true,
  },
});`,
    },
    "tsconfig.json": {
      language: "json",
      content: `{
  "compilerOptions": {
    "target": "ES2020",
    "module": "ESNext",
    "lib": ["ES2020", "DOM", "DOM.Iterable"],
    "jsx": "react-jsx",
    "strict": true,
    "moduleResolution": "bundler",
    "baseUrl": ".",
    "paths": {
      "@/*": ["./src/*"]
    }
  },
  "include": ["src"]
}`,
    },
    "README.md": {
      language: "markdown",
      content: `# My Project

A modern web application built with React, TypeScript, and Tailwind CSS.

## Getting Started

\`\`\`bash
npm install
npm run dev
\`\`\`
`,
    },
  };

  app.post("/api/projects", async (req, res) => {
    const user = await requireAuth(req, res);
    if (!user) {
      return;
    }

    const parsed = createProjectSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: "Invalid request payload" });
    }

    const { name = "Untitled Project", template = "react" } = parsed.data;
    const files = template === "blank" ? {} : REACT_TEMPLATE_FILES;
    const project = await storage.createProject(user.id, name, files);

    return res.status(201).json(project);
  });

  app.get("/api/projects", async (req, res) => {
    const user = await requireAuth(req, res);
    if (!user) {
      return;
    }

    const projects = await storage.getProjectsByUser(user.id);
    return res.json(projects);
  });

  app.get("/api/projects/:id", async (req, res) => {
    const user = await requireAuth(req, res);
    if (!user) {
      return;
    }

    const project = await storage.getProject(req.params.id);
    if (!project || project.userId !== user.id) {
      return res.status(404).json({ message: "Project not found" });
    }

    return res.json(project);
  });

  app.put("/api/projects/:id/files", async (req, res) => {
    const user = await requireAuth(req, res);
    if (!user) {
      return;
    }

    const parsed = updateFilesSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: "Invalid request payload" });
    }

    const project = await storage.getProject(req.params.id);
    if (!project || project.userId !== user.id) {
      return res.status(404).json({ message: "Project not found" });
    }

    const updated = await storage.updateProjectFiles(req.params.id, parsed.data.files);
    return res.json(updated);
  });

  app.patch("/api/projects/:id", async (req, res) => {
    const user = await requireAuth(req, res);
    if (!user) {
      return;
    }

    const parsed = renameProjectSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: "Invalid request payload" });
    }

    const project = await storage.getProject(req.params.id);
    if (!project || project.userId !== user.id) {
      return res.status(404).json({ message: "Project not found" });
    }

    const updated = await storage.renameProject(req.params.id, parsed.data.name);
    return res.json(updated);
  });

  app.delete("/api/projects/:id", async (req, res) => {
    const user = await requireAuth(req, res);
    if (!user) {
      return;
    }

    const project = await storage.getProject(req.params.id);
    if (!project || project.userId !== user.id) {
      return res.status(404).json({ message: "Project not found" });
    }

    await storage.deleteProject(req.params.id);
    return res.status(204).send();
  });

  // Clone website - fetch HTML from URL
  app.post("/api/clone-website", async (req: Request, res: Response) => {
    const user = await requireAuth(req, res);
    if (!user) {
      return;
    }

    try {
      const { url } = req.body;
      if (!url || typeof url !== "string") {
        return res.status(400).json({ message: "URL is required" });
      }

      let parsedUrl: URL;
      try {
        parsedUrl = normalizeUrl(url);
      } catch {
        return res.status(400).json({ message: "Invalid URL format" });
      }

      const directHeaders = {
        "User-Agent": "Mozilla/5.0 (compatible; SynapseBuilder/1.0)",
        Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "en-US,en;q=0.9",
        "Cache-Control": "no-cache",
      };

      const candidates: Array<() => Promise<{ html: string; source: string }>> = [
        async () => {
          const response = await fetchWithTimeout(parsedUrl.href, 12000, { headers: directHeaders, redirect: "follow" });
          if (!response.ok) {
            throw new Error(`Direct fetch failed: ${response.status} ${response.statusText}`);
          }

          return {
            html: await response.text(),
            source: "direct",
          };
        },
        async () => {
          // Free proxy fallback for websites that block common bot/user-agent fetches.
          const proxyUrl = `https://api.allorigins.win/raw?url=${encodeURIComponent(parsedUrl.href)}`;
          const response = await fetchWithTimeout(proxyUrl, 15000);
          if (!response.ok) {
            throw new Error(`AllOrigins failed: ${response.status} ${response.statusText}`);
          }

          return {
            html: await response.text(),
            source: "allorigins",
          };
        },
        async () => {
          // Free text snapshot fallback when normal HTML fetching is blocked.
          const snapshotUrl = `https://r.jina.ai/http://${parsedUrl.host}${parsedUrl.pathname}${parsedUrl.search}`;
          const response = await fetchWithTimeout(snapshotUrl, 15000);
          if (!response.ok) {
            throw new Error(`Jina fallback failed: ${response.status} ${response.statusText}`);
          }

          return {
            html: await response.text(),
            source: "jina",
          };
        },
      ];

      let rawHtml = "";
      let usedSource = "";
      let lastError = "Unknown clone error";

      for (const candidate of candidates) {
        try {
          const result = await candidate();
          rawHtml = result.html;
          usedSource = result.source;
          if (rawHtml.trim().length > 0) {
            break;
          }
        } catch (error) {
          lastError = error instanceof Error ? error.message : "Unknown clone error";
        }
      }

      if (!rawHtml.trim()) {
        return res.status(502).json({ message: `Failed to clone website: ${lastError}` });
      }

      const htmlDocument = ensureHtmlDocument(rawHtml);
      const normalizedHtml = sanitizeAndNormalizeHtml(htmlDocument, parsedUrl);

      return res.json({
        html: normalizedHtml,
        url: parsedUrl.href,
        title: parsedUrl.hostname,
        source: usedSource,
      });

    } catch (error: any) {
      return res.status(500).json({ message: error.message || "Internal server error" });
    }
  });

  return httpServer;
}
