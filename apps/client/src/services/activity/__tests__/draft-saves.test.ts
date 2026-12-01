import { describe, expect, it } from 'vitest';

import { startingDraft } from '../draft-saves';

const now = 1_000_000;
const here = 'laptop';
const copy = (body: string, revision: number, confirmed = false) => ({
  body,
  revision,
  confirmed,
});
const server = (body: string, deviceId: string, revision: number) => ({
  body,
  deviceId,
  revision,
});

describe('startingDraft', () => {
  it('takes the server draft when this device saved it at the copy revision or later', () => {
    expect(
      startingDraft(server('saved', here, now), copy('copy', now), here, now)
    ).toEqual({ body: 'saved', resend: undefined });
  });

  it('takes the copy and sends it again when the read missed this device’s last save', () => {
    const unsent = copy('typed before the reload', now);
    expect(
      startingDraft(server('older', here, now - 5), unsent, here, now)
    ).toEqual({ body: 'typed before the reload', resend: unsent });
  });

  it('takes a confirmed copy without sending it again when the read started before the save landed', () => {
    expect(
      startingDraft(
        server('older', here, now - 5),
        copy('newer', now, true),
        here,
        now
      )
    ).toEqual({ body: 'newer', resend: undefined });
  });

  it('takes another device’s draft over a confirmed copy', () => {
    expect(
      startingDraft(
        server('from the phone', 'phone', 1),
        copy('from here', now - 10, true),
        here,
        now
      )
    ).toEqual({ body: 'from the phone', resend: undefined });
  });

  it('keeps an unconfirmed copy over another device’s draft for a short while only', () => {
    const unsent = copy('from here', now - 1000);
    expect(
      startingDraft(server('from the phone', 'phone', 1), unsent, here, now)
    ).toEqual({ body: 'from here', resend: unsent });
    expect(
      startingDraft(
        server('from the phone', 'phone', 1),
        unsent,
        here,
        now + 60_000
      )
    ).toEqual({ body: 'from the phone', resend: undefined });
  });

  it('takes another device’s draft when the clock stepped back past the copy', () => {
    expect(
      startingDraft(
        server('from the phone', 'phone', 1),
        copy('from here', now + 60_000),
        here,
        now
      )
    ).toEqual({ body: 'from the phone', resend: undefined });
  });

  it('treats no stored draft as another device’s, so a fresh unsent copy still wins', () => {
    const unsent = copy('first words', now - 100);
    expect(startingDraft(server('', '', 0), unsent, here, now)).toEqual({
      body: 'first words',
      resend: unsent,
    });
  });
});
