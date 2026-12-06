// The forecast is asked for the city centre, never for where the phone is (privacy page:
// "city centre"). A position far from the centre must not reach the weather service.
/* eslint-disable import/first -- jest.mock calls are hoisted above the imports anyway */
import { afterEach, describe, expect, it, jest } from '@jest/globals';

type Mock = ReturnType<typeof jest.fn>;

jest.mock('@/lib/offline', () => ({ remember: (_g: string, _k: string, work: () => Promise<unknown>) => work() }));
jest.mock('../../assets/sparks/derby.jpg', () => 1, { virtual: true });

import { sparkHint } from '@/data/sparkHints';
import { sparkOf } from '@/content/sparks';

const now = new Date('2026-10-06T10:00:00Z');
const answer = () =>
  Promise.resolve({
    ok: true,
    json: () => Promise.resolve({ daily: { time: ['2026-10-08'], temperature_2m_max: [24], precipitation_probability_max: [0] } }),
  } as Response);

afterEach(() => {
  (globalThis.fetch as Mock | undefined)?.mockReset?.();
});

describe('sparkHint forecast place', () => {
  const home: [number, number] = [48.2049, 11.6123]; // a flat in the north-east of munich

  it('asks for the city centre, not the phone position', async () => {
    const fetch = jest.fn(answer) as Mock;
    globalThis.fetch = fetch;
    const h = await sparkHint(sparkOf('grill'), 'munchen', home, now);
    expect(h).not.toBeNull();
    const urls = fetch.mock.calls.map((c) => String(c[0]));
    expect(urls).toHaveLength(1);
    expect(urls[0]).toContain('latitude=48.14&longitude=11.58');
    expect(urls[0]).not.toContain('48.2');
    expect(urls[0]).not.toContain('11.61');
  });

  it('every mvp city has a centre, so the forecast still comes', async () => {
    for (const city of ['munchen', 'istanbul', 'berlin']) {
      const fetch = jest.fn(answer) as Mock;
      globalThis.fetch = fetch;
      expect(await sparkHint(sparkOf('grill'), city, home, now)).not.toBeNull();
      expect(String(fetch.mock.calls[0][0])).not.toContain('48.2');
    }
  });

  it('a city without a centre asks nobody, whatever the position', async () => {
    const fetch = jest.fn(answer) as Mock;
    globalThis.fetch = fetch;
    expect(await sparkHint(sparkOf('grill'), 'nowhere', home, now)).toBeNull();
    expect(await sparkHint(sparkOf('grill'), null, home, now)).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
  });
});
