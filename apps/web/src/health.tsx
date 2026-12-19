import { useQuery } from "@tanstack/react-query";
import { useSyncExternalStore } from "react";
import type { Health } from "@syncharbor/contracts";
import { Dropdown, Button, Failure, Skeleton } from "./ui";
import { ChevronDown } from "lucide-react";

function subscribe(listener: () => void) {
  window.addEventListener("online", listener);
  window.addEventListener("offline", listener);
  return () => {
    window.removeEventListener("online", listener);
    window.removeEventListener("offline", listener);
  };
}
export async function getReadiness(signal: AbortSignal) {
  const response = await fetch("/api/v1/health/ready", {
    signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
    cache: "no-store",
  });
  if (response.status === 503) return "Service unavailable";
  if (!response.ok) throw new Error("Health check failed");
  const body: Partial<Health> = await response.json();
  if (body.status !== "ready") throw new Error("Unexpected response");
  return "Service ready";
}
export function Connection() {
  const online = useSyncExternalStore(subscribe, () => navigator.onLine);
  const query = useQuery({
    queryKey: ["readiness", online],
    enabled: online,
    queryFn: ({ signal }) => getReadiness(signal),
    refetchInterval: 30000,
    staleTime: 0,
    gcTime: 0,
  });
  const label = !online
    ? "Browser offline"
    : query.isError
      ? "Service unreachable"
      : (query.data ?? "Checking service");
  const ready = label === "Service ready";
  return (
    <div className="connection">
      <span className="sr-only" role="status">
        {label}
      </span>
      <Dropdown
        label={label}
        trigger={
          <>
            <span className={ready ? "dot ready" : "dot"} />
            {label}
            <ChevronDown />
          </>
        }
      >
        <h2>Connection</h2>
        <p>Browser {online ? "online" : "offline"}</p>
        {!online ? (
          <p>Service status unknown</p>
        ) : query.isFetching ? (
          <Skeleton />
        ) : ready ? (
          <>
            <p>API and database available</p>
            <Button onClick={() => void query.refetch()}>Check again</Button>
          </>
        ) : (
          <Failure retry={() => void query.refetch()}>{label}</Failure>
        )}
        <small>Editing and sync are planned.</small>
      </Dropdown>
    </div>
  );
}
