import './ui/styles.css';
import { NightshiftGame } from './game';

function hasWebGL(): boolean {
  try {
    const c = document.createElement('canvas');
    return Boolean(window.WebGLRenderingContext && (c.getContext('webgl2') || c.getContext('webgl')));
  } catch {
    return false;
  }
}

async function bootstrap(): Promise<void> {
  const canvas = document.getElementById('game-canvas') as HTMLCanvasElement | null;
  const uiRoot = document.getElementById('ui-root');

  if (!canvas || !uiRoot) {
    throw new Error('NIGHT RIDE failed to locate canvas or UI root elements.');
  }

  if (!hasWebGL()) {
    uiRoot.innerHTML = `
      <div style="position:fixed;inset:0;background:#07080d;color:#f3f7fc;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;padding:24px;text-align:center;font-family:Inter,sans-serif;">
        <h1 style="letter-spacing:0.14em;color:#00e5ff;">NIGHT RIDE</h1>
        <p style="max-width:440px;color:#b8c7dc;line-height:1.5;">
          WebGL could not be initialized on this device or browser. Please enable hardware acceleration or open NIGHT RIDE in a modern browser (Chrome, Safari, Edge, Firefox).
        </p>
      </div>
    `;
    return;
  }

  const game = new NightshiftGame(canvas, uiRoot);
  try {
    await game.init();
  } catch (err) {
    console.error('[NIGHT RIDE] Fatal initialization error:', err);
    const status = document.getElementById('loader-status');
    if (status) {
      status.textContent = `Startup failed: ${err instanceof Error ? err.message : String(err)}`;
      status.style.color = '#ff6b7d';
    }
  }
}

bootstrap();
