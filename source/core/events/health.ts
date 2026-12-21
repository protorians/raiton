import { HealthCheckManager, type HealthCheckCheck, type HealthCheckStatus } from "../../framework/health-check.ts";
import { EventBusManager } from "./manager.ts";

export function eventHealthCheck(): HealthCheckCheck {
    return {
        name: "events",
        async check(): Promise<{ status: HealthCheckStatus; message?: string }> {
            const manager = EventBusManager.current;
            if (!manager.enabled) return { status: "healthy", message: "events disabled" };
            const health = await manager.health();
            if (health.status === "unhealthy") {
                return { status: "unhealthy", message: "event transport unavailable" };
            }
            if (health.status === "degraded") {
                return { status: "degraded", message: "event runtime degraded" };
            }
            return {
                status: "healthy",
                message: `${health.subscribers.active} active subscriber(s)`,
            };
        },
    };
}

export function registerEventsHealthCheck(): void {
    HealthCheckManager.registerCheck(eventHealthCheck());
}
