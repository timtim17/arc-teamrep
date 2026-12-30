import { Route, Switch } from 'wouter-preact';
import { Layout } from './components/Layout';
import { AuthCallbackPage } from './pages/AuthCallbackPage';
import { HomePage } from './pages/HomePage';
import { MockLoginPage } from './pages/MockLoginPage';
import { POCPage } from './pages/POCPage';
import { TeamDashboardPage } from './pages/TeamDashboardPage';
import { TransferAcceptPage } from './pages/TransferAcceptPage';
import { TransferPage } from './pages/TransferPage';
import { useTranslation } from './i18n';
import { SessionProvider } from './session';

function NotFoundPage() {
  const { t } = useTranslation();
  return (
    <div class="page-container">
      <div class="arc-card">
        <h2>{t('notFound.title')}</h2>
        <p class="arc-muted">{t('notFound.body')}</p>
        <a href="/" class="arc-btn arc-btn-primary">
          {t('common.backHome')}
        </a>
      </div>
    </div>
  );
}

export function App() {
  return (
    <SessionProvider>
      <Layout>
        <Switch>
          <Route path="/" component={HomePage} />
          <Route path="/auth/mock" component={MockLoginPage} />
          <Route path="/auth/callback" component={AuthCallbackPage} />
          <Route path="/teams/:key" component={TeamDashboardPage} />
          <Route path="/teams/:key/poc" component={POCPage} />
          <Route path="/teams/:key/transfer" component={TransferPage} />
          <Route path="/transfer/:token" component={TransferAcceptPage} />
          <Route component={NotFoundPage} />
        </Switch>
      </Layout>
    </SessionProvider>
  );
}
