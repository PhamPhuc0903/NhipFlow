import { LocaleContext } from "../i18n/LocaleContext";
import type { ContextType } from "react";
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
    static contextType = LocaleContext;
    declare context: ContextType<typeof LocaleContext>;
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
                    title={
                        this.context?.t("This page could not load") ?? "This page could not load"
                    }
                    subTitle={
                        this.context?.t(
                            "The connection may have dropped, or NhipFlow may have been updated. Reload to try again. Unsaved changes may be lost.",
                        ) ??
                        "The connection may have dropped, or NhipFlow may have been updated. Reload to try again. Unsaved changes may be lost."
                    }
                    extra={
                        <Space wrap>
                            <Button type="primary" onClick={() => window.location.reload()}>
                                {this.context?.t("Reload page") ?? "Reload page"}
                            </Button>
                            <Button href="/dashboard">
                                {this.context?.t("Back to overview") ?? "Back to overview"}
                            </Button>
                        </Space>
                    }
                />
            </div>
        );
    }
}
