import '@awesome.me/webawesome/dist/styles/webawesome.css';
import '../public/styles/theme.css';
import '../public/styles/global.css';
import { render } from 'preact';
import { App } from './app';
import { I18nProvider } from './i18n';

const root = document.getElementById('root');
if (root) {
  render(
    <I18nProvider>
      <App />
    </I18nProvider>,
    root,
  );
}
