import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { AccountView } from "@syncharbor/contracts";
import { api, Failure } from "./Identity";

export const prefix = (account: AccountView) => [
  "workspaces",
  account.id,
  account.sessionId,
];
export const field = (form: HTMLFormElement, name: string) =>
  String(new FormData(form).get(name) ?? "");
export const failure = (error: unknown) =>
  error instanceof Failure && error.status === 409
    ? "The workspace or membership changed. Refresh and try again."
    : error instanceof Failure && [403, 404].includes(error.status)
      ? "This action or resource is no longer available."
      : error instanceof Failure && error.status === 422
        ? "Check the supplied fields."
        : error instanceof Failure && error.status === 429
          ? "Too many attempts. Wait before retrying."
          : "Unable to confirm this action. Refresh before retrying.";
export function useWorkspaceQuery<T>(
  account: AccountView,
  key: string[],
  path: string,
  enabled = true,
) {
  return useQuery({
    queryKey: [...prefix(account), ...key],
    queryFn: ({ signal }) => api<T>(path, "GET", { account, signal }),
    enabled,
    retry: false,
    gcTime: 0,
    refetchInterval: 10000,
    networkMode: "always",
    refetchOnMount: "always",
  });
}
export function useActions(
  account: AccountView,
  expired: () => void,
  formatError: (error: unknown) => string = failure,
) {
  const client = useQueryClient();
  const alive = useRef(true);
  const running = useRef(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  async function run<T>(
    work: () => Promise<T>,
    done: (value: T) => void,
    text: string,
  ) {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setMessage("");
    setError("");
    try {
      const value = await work();
      await client.invalidateQueries({ queryKey: prefix(account) });
      if (typeof BroadcastChannel !== "undefined") {
        const channel = new BroadcastChannel("syncharbor.workspaces");
        channel.postMessage("changed");
        channel.close();
      }
      if (alive.current) {
        done(value);
        setMessage(text);
      }
    } catch (e) {
      await client.invalidateQueries({ queryKey: prefix(account) });
      if (alive.current) {
        if (e instanceof Failure && e.status === 401) expired();
        else setError(formatError(e));
      }
    } finally {
      running.current = false;
      if (alive.current) setBusy(false);
    }
  }
  return {
    busy,
    run,
    feedback: (
      <>
        <p role="alert" className="identity-error" hidden={!error}>
          {error}
        </p>
        <p role="status" className="identity-notice">
          {message}
        </p>
      </>
    ),
  };
}
