import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { getLang } from './i18n.ts';
import { z } from 'zod';
import './styles.css';

// The page may not make code from text
z.config({ jitless: true });

document.documentElement.lang = getLang() === 'zh' ? 'zh-CN' : 'en';
createRoot(document.getElementById('root')!).render(<App />);
