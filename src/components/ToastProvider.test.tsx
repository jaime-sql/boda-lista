import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { UI_LANG_KEY } from '../lib/uiLang';
import { ToastProvider, useToast } from './ToastProvider';

function ShowToast() {
  const publish = useToast();
  return (
    <button type="button" onClick={() => publish({ title: 'Listo' })}>
      Show
    </button>
  );
}

afterEach(() => {
  cleanup();
  localStorage.removeItem(UI_LANG_KEY);
});

describe('ToastProvider', () => {
  it('labels the close button in the stored UI language', async () => {
    const user = userEvent.setup();
    const { unmount } = render(
      <ToastProvider>
        <ShowToast />
      </ToastProvider>,
    );
    await user.click(screen.getByRole('button', { name: 'Show' }));
    expect(screen.getByRole('button', { name: 'Close' })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Notices' })).toBeTruthy();
    unmount();

    localStorage.setItem(UI_LANG_KEY, 'es');
    render(
      <ToastProvider>
        <ShowToast />
      </ToastProvider>,
    );
    await user.click(screen.getByRole('button', { name: 'Show' }));
    expect(screen.getByRole('button', { name: 'Cerrar' })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Avisos' })).toBeTruthy();
  });
});
