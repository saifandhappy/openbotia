export function LoadingPanel({ label = "Loading live data…" }: { label?: string }) {
  return (
    <div className="notice" role="status" aria-live="polite">
      {label}
    </div>
  );
}

export function ErrorPanel({ message }: { message: string }) {
  return (
    <div className="notice notice--error" role="alert">
      {message}
    </div>
  );
}

export function EmptyPanel({ children }: { children: React.ReactNode }) {
  return <div className="notice">{children}</div>;
}
