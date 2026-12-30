import { useParams } from 'wouter-preact';
import { AuthGuard } from '../components/AuthGuard';
import POCManager from '../components/POCManager';

export function POCPage() {
  const params = useParams<{ key: string }>();
  const teamKey = params.key ?? '';

  return (
    <div class="page-container">
      <a href="/" class="back-link">
        &larr; Back to Dashboard
      </a>
      <AuthGuard>
        <POCManager teamKey={teamKey} />
      </AuthGuard>
    </div>
  );
}
