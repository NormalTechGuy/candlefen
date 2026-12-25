import { expect, test } from 'vitest';
import { finger, stick } from './touch.ts';

test('stick ignores small drift and preserves diagonal direction without exceeding full speed', () => {
  const output = { forward: 0, right: 0 };
  stick(0, -24, output);
  expect(output.forward).toBeCloseTo(.5, 1);
  stick(-90, 120, output);
  expect(output.right).toBeCloseTo(-.6);
  expect(output.forward).toBeCloseTo(-.8);
  stick(-2, 3, output);
  expect(output).toEqual({ forward: 0, right: 0 });
});

test('cancellation and lost capture release only the owning finger, exactly once, without a tap', () => {
  const node = {} as HTMLElement;
  const captured = new Set<number>();
  node.setPointerCapture = id => { captured.add(id); };
  node.hasPointerCapture = id => captured.has(id);
  node.releasePointerCapture = id => { captured.delete(id); };
  const events: string[] = [];
  const release = finger(node, () => events.push('hold'), up => events.push(up ? 'tap' : 'release'));
  const first = Object.assign(new Event('pointerdown'), { pointerId: 4, button: 0 }) as PointerEvent;
  const second = Object.assign(new Event('pointerdown'), { pointerId: 6, button: 0 }) as PointerEvent;
  node.onpointerdown!(first);
  node.onpointercancel!(second);
  expect(events).toEqual(['hold']);
  node.onpointercancel!(first);
  node.onlostpointercapture!(first);
  node.onpointerdown!(second);
  node.onlostpointercapture!(second);
  node.onpointerup!(second);
  release();
  expect(events).toEqual(['hold', 'release', 'hold', 'release']);
  expect(captured.size).toBe(0);
});
