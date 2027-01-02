import type { ReactNode } from "react";
import "./EmptyState.css";

export function EmptyState({
    icon,
    title,
    description,
    actions,
}: {
    icon: ReactNode;
    title: string;
    description: string;
    actions?: ReactNode;
}) {
    return (
        <div className="tm-empty-state">
            <span className="tm-empty-icon" aria-hidden="true">
                {icon}
            </span>
            <h2>{title}</h2>
            <p>{description}</p>
            {actions && <div className="tm-empty-actions">{actions}</div>}
        </div>
    );
}
