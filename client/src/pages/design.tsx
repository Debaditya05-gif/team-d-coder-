import React from "react";
import DesignEditor from "@/components/design/DesignEditor";

class DesignErrorBoundary extends React.Component<
    { children: React.ReactNode },
    { hasError: boolean; message: string }
> {
    state = {
        hasError: false,
        message: "",
    };

    static getDerivedStateFromError(error: Error) {
        return {
            hasError: true,
            message: error.message || "Unexpected Design Editor error",
        };
    }

    override componentDidCatch(error: Error) {
        console.error("Design editor crashed:", error);
    }

    override render() {
        if (!this.state.hasError) {
            return this.props.children;
        }

        return (
            <div className="min-h-screen bg-[hsl(240,10%,4%)] text-foreground flex items-center justify-center p-6">
                <div className="max-w-lg rounded-xl border border-[hsl(240,5%,15%)] bg-[hsl(240,10%,6%)] p-5">
                    <h1 className="text-lg font-semibold mb-2">Design Editor failed to load</h1>
                    <p className="text-sm text-muted-foreground mb-4">{this.state.message}</p>
                    <button
                        onClick={() => window.location.reload()}
                        className="px-3 py-2 text-xs rounded-md bg-primary/20 text-primary border border-primary/30 hover:bg-primary/30"
                    >
                        Reload editor
                    </button>
                </div>
            </div>
        );
    }
}

export default function Design() {
    return (
        <DesignErrorBoundary>
            <DesignEditor />
        </DesignErrorBoundary>
    );
}
