import { render, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useReveal } from './useReveal';

function Page({ late }: { late: boolean }) {
  useReveal();
  return (
    <>
      <p data-reveal="left">primeiro</p>
      {late && <p data-reveal="left">depois</p>}
    </>
  );
}

describe('useReveal', () => {
  it('revela também o que aparece depois da montagem', async () => {
    const { rerender, getByText } = render(<Page late={false} />);

    rerender(<Page late />);

    await waitFor(() => expect(getByText('depois').hasAttribute('data-in')).toBe(true));
    expect(getByText('primeiro').hasAttribute('data-in')).toBe(true);
  });
});
