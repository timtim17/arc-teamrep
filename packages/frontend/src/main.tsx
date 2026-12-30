import '@awesome.me/webawesome/dist/styles/webawesome.css';
import '../public/styles/theme.css';
import '../public/styles/global.css';
import { render } from 'preact';
import { App } from './app';

const root = document.getElementById('root');
if (root) {
  render(<App />, root);
}
