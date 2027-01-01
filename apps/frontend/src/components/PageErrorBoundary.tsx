import { Component, type ReactNode } from "react";
import { Button, Result, Space } from "antd";

type Props = {
    children: ReactNode;
    resetKey?: string;
    fullPage?: boolean;
};
type State = { failed: boolean };

// Handles render and lazy-chunk failures, including stale tabs after a deployment.
// Never auto-reload or replay mutations; the user decides when to reload.
export class PageErrorBoundary extends Component<Props, State> {
    state: State = { failed: false };

    static getDerivedStateFromError(): State {
        return { failed: true };
    }

    componentDidUpdate(previous: Props) {
        if (this.state.failed && previous.resetKey !== this.props.resetKey) {
            this.setState({ failed: false });
        }
    }

    render() {
        if (!this.state.failed) return this.props.children;
        return (
            <div
                role="alert"
                style={{
                    display: "grid",
                    placeItems: "center",
                    minHeight: this.props.fullPage ? "100dvh" : 320,
                }}
            >
                <Result
                    status="error"
                    title="This page could not load"
                    subTitle="The connection may have dropped, or NhipFlow may have been updated. Reload to try again. Unsaved changes may be lost."
                    extra={
                        <Space wrap>
                            <Button type="primary" onClick={() => window.location.reload()}>
                                Reload page
                            </Button>
                            <Button href="/dashboard">Back to overview</Button>
                        </Space>
                    }
                />
            </div>
        );
    }
}
