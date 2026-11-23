// 3R-2 follow-up: the one startup failure surface. A failed boot used to be a
// toast — gone in a few seconds, with the shell rendered over empty state. This
// states what happened and offers the only recovery that exists (re-read).
import { Button, EmptyState } from "./ui";

export interface BootFailureProps {
  message: string;
  onRetry: () => void;
}

export function BootFailure(props: BootFailureProps) {
  return (
    <div class="boot-failure" role="alert" aria-label="Startup failed">
      <EmptyState
        icon="alert"
        title="Neelima could not finish starting"
        action={
          <Button variant="primary" onClick={() => props.onRetry()}>
            Retry startup
          </Button>
        }
      >
        {props.message}
      </EmptyState>
    </div>
  );
}

export default BootFailure;
