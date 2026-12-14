// Prototype only, over a made-up call. Not part of the app's build or routes.
//   npx vite --config prototypes/intake-call-assistant/vite.config.ts
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/inter';
import '@/index.css';
import IntakeCallAssistant from '@/components/intakeCallAssistant/IntakeCallAssistant';
import { FICTIONAL_CALL, FICTIONAL_CURRENT_ANSWERS } from '@/lib/intakeCallAssistant/fictionalCall';

createRoot(document.getElementById('root')!).render(
  <IntakeCallAssistant transcript={FICTIONAL_CALL} current={FICTIONAL_CURRENT_ANSWERS} />,
);
