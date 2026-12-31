export function Loading({ label }: { label: string }) {
  return (
    <p class="arc-loading" role="status" aria-live="polite">
      <span class="arc-spinner" aria-hidden="true" />
      <span>{label}</span>
    </p>
  );
}
