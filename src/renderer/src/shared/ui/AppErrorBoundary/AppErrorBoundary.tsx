import { ERROR_SCREEN_BACKGROUND, ERROR_SCREEN_MUTED, ERROR_SCREEN_TEXT } from "@shared/app-chrome";
import { Component, type ErrorInfo, type ReactNode } from "react";

interface Props {
  children: ReactNode;
}

interface State {
  error: Error | null;
}

/**
 * Last-resort renderer crash chrome. Must not depend on Mantine/theme — those
 * providers may be what threw (blank navy window otherwise).
 */
export class AppErrorBoundary extends Component<Props, State> {
  override state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error("NewGen renderer crashed", error, info.componentStack);
  }

  override render(): ReactNode {
    if (this.state.error === null) {
      return this.props.children;
    }
    const message = this.state.error.message || "Unknown error";
    return (
      <div
        role="alert"
        data-app-error-boundary
        style={{
          minHeight: "100vh",
          margin: 0,
          padding: 32,
          boxSizing: "border-box",
          /*
           * Literal colours on purpose. This screen exists for the case where the providers
           * themselves threw, and the `--app-color-*` variables are injected by the Mantine
           * resolver - so relying on them here would render an unstyled page in exactly the
           * failure this boundary is for. The values live in `shared/app-chrome` and a test
           * keeps them equal to the rendered dark ramp, instead of "by eye" drifting.
           */
          background: ERROR_SCREEN_BACKGROUND,
          color: ERROR_SCREEN_TEXT,
          fontFamily: '"Segoe UI", Arial, sans-serif',
        }}
      >
        <h1 style={{ fontSize: 22, margin: "0 0 12px" }}>NewGen hit an error</h1>
        <p style={{ color: ERROR_SCREEN_MUTED, maxWidth: 560, lineHeight: 1.45 }}>
          The window stayed open so you can reload. Your servers are not stopped from this screen.
        </p>
        <p
          style={{
            color: ERROR_SCREEN_MUTED,
            fontSize: 13,
            wordBreak: "break-word",
            maxWidth: 640,
          }}
        >
          {message}
        </p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          style={{
            marginTop: 16,
            padding: "8px 14px",
            border: "none",
            borderRadius: 8,
            background: "#3b8cff",
            color: "#fff",
            fontWeight: 600,
            cursor: "pointer",
          }}
        >
          Reload NewGen
        </button>
      </div>
    );
  }
}
