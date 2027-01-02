import { useLocale } from "../../i18n/LocaleContext";
import { useEffect, useState } from "react";
import { Alert, Button, Card, Empty, Segmented, Select, Skeleton, Typography } from "antd";
import { Link, useSearchParams } from "react-router-dom";
import { organizationApi, type Organization } from "../spaces/OrganizationApi";
import { ticketError } from "../tickets/TicketApi";
import { PortfolioOverview } from "./PortfolioOverview";
import { ResourcePlanner } from "./ResourcePlanner";
import "../inventory/Inventory.css";
import "./Portfolio.css";

export default function PortfolioPage() {
    const { t: tr } = useLocale();
    const [params, setParams] = useSearchParams();
    const [organizations, setOrganizations] = useState<Organization[] | null>(null);
    const [error, setError] = useState("");
    const [tick, setTick] = useState(0);
    useEffect(() => {
        const c = new AbortController();
        organizationApi
            .list(c.signal)
            .then((r) => {
                if (!c.signal.aborted) {
                    setOrganizations(r);
                    setError("");
                }
            })
            .catch((e) => {
                if (!c.signal.aborted) {
                    setOrganizations(null);
                    setError(ticketError(e));
                }
            });
        return () => c.abort();
    }, [tick]);
    const org = organizations?.find((o) => o.id === params.get("org")) ?? organizations?.[0];
    const view = params.get("view") === "resources" ? "resources" : "portfolios";
    const id = params.get("id");
    function navigate(orgId: string, next: string, entity?: string) {
        const to = new URLSearchParams({ org: orgId, view: next });
        if (entity) to.set("id", entity);
        setParams(to);
    }
    return (
        <main className="tm-feature-page inventory-page portfolio-page">
            <div className="tm-page-heading">
                <div>
                    <Typography.Title level={2}>{tr("Portfolio &amp; resources")}</Typography.Title>
                    <Typography.Text type="secondary">
                        {tr("Track project outcomes and plan capacity across your organization.")}
                    </Typography.Text>
                </div>
                {org && (
                    <Select
                        className="inv-space"
                        showSearch
                        optionFilterProp="label"
                        aria-label={tr("Organization")}
                        value={org.id}
                        onChange={(v) => navigate(v, view)}
                        options={organizations?.map((o) => ({ value: o.id, label: o.name }))}
                    />
                )}
            </div>
            {error ? (
                <Alert
                    type="error"
                    showIcon
                    message={error}
                    action={<Button onClick={() => setTick((v) => v + 1)}>{tr("Retry")}</Button>}
                />
            ) : !organizations ? (
                <Skeleton active />
            ) : !org ? (
                <Card>
                    <Empty
                        description={tr(
                            "Create or join an organization to manage portfolios and capacity.",
                        )}
                    >
                        <Link to="/spaces">
                            <Button type="primary">{tr("Open Spaces")}</Button>
                        </Link>
                    </Empty>
                </Card>
            ) : (
                <>
                    <Segmented
                        className="inv-navigation"
                        size="large"
                        value={view}
                        options={[
                            { label: tr("Portfolios"), value: "portfolios" },
                            { label: tr("Resource planner"), value: "resources" },
                        ]}
                        onChange={(v) => navigate(org.id, v)}
                    />
                    {view === "portfolios" ? (
                        <PortfolioOverview
                            key={org.id}
                            org={org.id}
                            id={id}
                            open={(p) => navigate(org.id, "portfolios", p)}
                            back={() => navigate(org.id, "portfolios")}
                        />
                    ) : (
                        <ResourcePlanner key={org.id} org={org.id} />
                    )}
                </>
            )}
        </main>
    );
}
