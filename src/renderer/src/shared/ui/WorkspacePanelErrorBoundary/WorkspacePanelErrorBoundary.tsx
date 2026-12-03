import { useNewGenLabel } from "@app/newGenLabels";
import { Button, Stack, Text } from "@mantine/core";
import { AppAlert } from "@ui/AppAlert/AppAlert";
import { Component, type ErrorInfo, type ReactNode } from "react";

interface Props {
  /** Remount / reset key — typically workspace tab id + server id. */
  resetKey: string;
  children: ReactNode;
}

interface State {
  error: Error | null;
}

/**
 * Isolates workspace tab crashes so Mods/Launch/Logs throws do not blank the App shell (#209).
 */
export class WorkspacePanelErrorBoundary extends Component<Props, State> {
  override state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  override componentDidUpdate(previous: Props): void {
    if (previous.resetKey !== this.props.resetKey && this.state.error !== null) {
      this.setState({ error: null });
    }
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error("Workspace panel crashed", error, info.componentStack);
  }

  private handleRetry = (): void => {
    this.setState({ error: null });
  };

  override render(): ReactNode {
    if (this.state.error !== null) {
      return <PanelError error={this.state.error} onRetry={this.handleRetry} />;
    }
    return this.props.children;
  }
}

function PanelError({ error, onRetry }: { error: Error; onRetry: () => void }): ReactNode {
  const tr = useNewGenLabel();
  return (
    <AppAlert color="red" variant="light" title={tr("This panel hit an error")}>
      <Stack gap="md">
        <Text size="sm">
          {tr("The rest of NewGen is still running. Retry this panel, or switch tabs and come back.")}
        </Text>
        <Text size="xs" c="dimmed" style={{ wordBreak: "break-word" }}>
          {error.message || tr("Unknown error")}
        </Text>
        <Button size="sm" variant="default" onClick={onRetry} w="fit-content">
          {tr("Retry panel")}
        </Button>
      </Stack>
    </AppAlert>
  );
}
