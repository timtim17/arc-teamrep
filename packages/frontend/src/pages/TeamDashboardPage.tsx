import { useParams } from 'wouter-preact';
import { AuthGuard } from '../components/AuthGuard';
import TeamStatus from '../components/TeamStatus';

export function TeamDashboardPage() {
  const params = useParams<{ key: string }>();
  const teamKey = params.key ?? '';

  return (
    <div class="page-container">
      <a href="/" class="back-link">
        &larr; Back to Home
      </a>
      <AuthGuard>
        <TeamStatus teamKey={teamKey} />
      </AuthGuard>
    </div>
  );
}
