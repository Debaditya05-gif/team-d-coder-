# Synapse Studio 🧠✨

Synapse Studio is a next-generation, AI-driven website builder designed for high-velocity frontend development. Describe your vision, and Synapse Studio will generate clean, modular, production-ready React code in real-time, leveraging advanced AI models like Gemini 1.5 Pro.

![Synapse Studio Logo](./client/public/logo.png)

---

## 🚀 Key Features

- **Gemini 1.5 Pro Integration**: Powered by Google's latest AI models for intelligent code generation and architectural guidance.
- **Production React Code**: Generates pristine, modular React components styled with Tailwind CSS, ready for immediate use.
- **Interactive Workspace**: A sophisticated split-pane environment featuring:
    - **AI Chat Interface**: Real-time interaction with Synapse AI for code generation and iterative improvements.
    - **Live Preview**: Instant visual feedback of your components across different device sizes.
    - **Integrated Code Editor**: A full-featured Monaco editor for direct manual code adjustments.
- **Comprehensive Dashboard**: Track your project history, AI generation stats, and manage your profile in a sleek, user-centric dashboard.
- **Figma-like Design Editor**: A robust canvas environment for visual UI creation with layers, toolbars, and property panels for precise control.
- **Secure Authentication**: Built-in authentication flow with a highly animated and engaging user onboarding experience.
- **Professional SaaS UI**: Built with a modern, enterprise-grade dark/light mode interface featuring smooth Framer Motion animations.

---

## 🎨 Frontend Architecture

The frontend is built with a modern React stack, focusing on performance, modularity, and a premium user experience.

### **Core Technologies**
- **Framework**: [React 19](https://react.dev/)
- **Build Tool**: [Vite](https://vitejs.dev/)
- **Styling**: [Tailwind CSS v4](https://tailwindcss.com/)
- **Animations**: [Framer Motion](https://www.framer.com/motion/)
- **Editor**: [Monaco Editor](https://microsoft.github.io/monaco-editor/)
- **UI Components**: [Radix UI](https://www.radix-ui.com/) & [shadcn/ui](https://ui.shadcn.com/)
- **Routing**: [Wouter](https://github.com/molefrog/wouter)
- **Data Fetching**: [TanStack Query](https://tanstack.com/query/latest)

### **Key Directories**
- `client/src/components/ui`: Base UI components built with shadcn/ui.
- `client/src/components/workspace`: The core building interface (Chat, Editor, Preview).
- `client/src/components/design`: The visual design editor canvas.
- `client/src/pages`: Application routes (Home, Auth, Dashboard, Workspace, Design).

---

## ⚙️ Backend Architecture

The backend is a robust Express.js server designed for speed and simplicity, utilizing file-based storage for zero-config deployment.

### **Core Technologies**
- **Server**: [Express.js](https://expressjs.com/)
- **Persistence**: File-based JSON storage (simulating a database for local development).
- **AI Integration**: Direct integration with Google's Gemini API via `fetch`.
- **Authentication**: Bearer token authentication with secure password hashing.
- **Validation**: [Zod](https://zod.dev/) for strict schema validation.

### **Key Modules**
- `server/storage.ts`: Manages data persistence using JSON files in the `data/` directory.
- `server/gemini.ts`: Handles all communication with the Gemini AI model.
- `server/routes.ts`: Defines authentication, chat, dashboard, project, and clone API routes.
- `server/terminal.ts`: Provides authenticated terminal websocket sessions.

---

## 📦 Getting Started

### Prerequisites
- **Node.js**: v20 or higher is recommended.
- **Package Manager**: npm (standard) or your preferred alternative.

### Installation

1. **Clone the repository**:
   ```bash
   git clone https://github.com/yourusername/synapse-builder.git
   cd synapse-builder
   ```

2. **Install dependencies**:
   ```bash
   npm install
   ```

3. **Set up Environment Variables**:
   Create a `.env` file in the root directory.
   ```env
   SESSION_SECRET=change_me_to_a_random_secret

   # Primary provider
   GEMINI_API_KEY=your_gemini_api_key

   # Optional failover providers
   ANTHROPIC_API_KEY=your_claude_key
   OPENAI_API_KEY=your_openai_key
   GROQ_API_KEY=your_groq_key
   PERPLEXITY_API_KEY=your_perplexity_key
   ```

   The backend automatically fails over across available providers if one returns quota/rate-limit/provider errors.

4. **Start the development server**:
   Synapse Studio uses a unified development environment. Running the command below starts **both** the Express backend and the Vite frontend simultaneously on the same port.
   ```bash
   npm run dev
   ```

   The application (Frontend + API) will be available at `http://localhost:5000`.

---

## 🚀 How it Works (Unified Server)

Unlike traditional setups where you run the frontend and backend separately, Synapse Studio integrates them:

- **Development Mode**: When you run `npm run dev`, the Express server starts and automatically attaches the **Vite middleware**. This means your API and your React app both live on `localhost:5000`, eliminating CORS issues and simplifying development.
- **Production Mode**: In production (`npm start`), the Express server serves the pre-built static files from the `dist/public` folder.

---

## 🏗️ Project Structure

```text
├── client/               # React frontend application
│   ├── public/           # Static assets (images, logos)
│   └── src/
│       ├── components/   # UI, Layout, Workspace, and Design components
│       ├── hooks/        # Custom React hooks
│       ├── lib/          # Utility functions and shared libraries
│       └── pages/        # Application views and routes
├── server/               # Express backend application
│   ├── gemini.ts         # Gemini AI integration logic
│   ├── storage.ts        # File-based persistence layer
│   ├── terminal.ts       # Authenticated terminal websocket logic
│   └── routes.ts         # API endpoints and server routing
├── shared/               # Shared Zod schemas and TypeScript types
├── data/                 # Persistent storage (JSON files)
└── package.json          # Project dependencies and scripts
```

---

## 📄 License

This project is licensed under the MIT License.
