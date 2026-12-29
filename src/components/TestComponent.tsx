import { useState } from 'preact/hooks';

interface TestComponentProps {
  initialCount?: number;
}

export default function TestComponent({ initialCount = 0 }: TestComponentProps) {
  const [count, setCount] = useState(initialCount);

  return (
    <div style={{ padding: '1rem', border: '1px solid var(--wa-color-neutral-300)', borderRadius: 'var(--wa-border-radius-m)' }}>
      <h3 style={{ marginTop: 0 }}>Preact Component Test</h3>
      <p>Count: {count}</p>
      <button 
        onClick={() => setCount(count + 1)}
        style={{
          background: 'var(--arc-blue)',
          color: 'white',
          border: 'none',
          padding: '0.5rem 1rem',
          borderRadius: 'var(--wa-border-radius-m)',
          cursor: 'pointer'
        }}
      >
        Increment
      </button>
      <p style={{ fontSize: 'var(--wa-font-size-s)', color: 'var(--wa-color-text-quiet)', marginTop: '1rem' }}>
        This component demonstrates Preact integration with Astro.
      </p>
    </div>
  );
}
