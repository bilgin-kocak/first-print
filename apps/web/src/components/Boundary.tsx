import { Component, type ReactNode } from "react";
import { Button, Status } from "./ui";

interface Props {
  /**
   * The id of the section inside. A sentence in its place has it too, so links to the section still
   * lead there.
   */
  id?: string;
  children: ReactNode;
}

/**
 * Around one section of the page. If the section can't be rendered, a sentence stands there and the
 * others stay as they are.
 */
export class Boundary extends Component<Props, { failed: boolean }> {
  override state = { failed: false };

  /** React writes the error itself to the console. */
  static getDerivedStateFromError() {
    return { failed: true };
  }

  override render() {
    if (!this.state.failed) return this.props.children;
    return (
      <section id={this.props.id} className="band">
        <div className="wrap segments-row">
          <span role="alert">
            <Status tone="warn">This part of the page couldn’t be shown.</Status>
          </span>
          <Button
            className="button button-line button-small"
            onClick={() => window.location.reload()}
          >
            Reload the page
          </Button>
        </div>
      </section>
    );
  }
}
