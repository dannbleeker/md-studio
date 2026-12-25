import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { Dialog } from './Dialog';

it('closes on a click on the backdrop, not on a drag that ends there', () => {
  const onClose = vi.fn();
  render(
    <Dialog open title="T" onClose={onClose}>
      <p>text</p>
    </Dialog>
  );
  const dialog = screen.getByRole('dialog');
  // Selecting text and letting go outside: the click lands on the common ancestor.
  fireEvent.pointerDown(screen.getByText('text'));
  fireEvent.click(dialog);
  expect(onClose).not.toHaveBeenCalled();
  fireEvent.pointerDown(dialog);
  fireEvent.click(dialog);
  expect(onClose).toHaveBeenCalledOnce();
});
