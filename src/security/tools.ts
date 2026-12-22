import { z } from 'zod';
import { defineTool } from '../ai/tools.js';
import type { Clock } from '../core/clock.js';
import type { AutonomyService } from './autonomy.js';

/**
 * The AI may reduce its own autonomy (pause its initiatives) but resuming needs the owner's confirmation.
 * Permission levels are deliberately not exposed as tools: only the owner changes them, with /autonomie.
 */
export function autonomyTools(autonomy: AutonomyService, clock: Clock) {
  return [
    defineTool({
      name: 'initiatives_pause',
      description: 'Suspend les initiatives de Koro (surveillance horaire, routines, bilans) pour une durée ou jusqu’à reprise. Les rappels continuent.',
      capability: 'autonomy.pause',
      defaultLevel: 'auto',
      schema: z.object({ hours: z.number().int().min(1).max(24 * 60).optional() }),
      summary: (a) => `Suspendre les initiatives${a.hours ? ` ${a.hours} h` : ''}`,
      run: async (a) => {
        await autonomy.pauseInitiatives(a.hours ? new Date(clock.now().getTime() + a.hours * 3_600_000) : undefined, 'koro');
        return { paused: true };
      },
    }),
    defineTool({
      name: 'initiatives_resume',
      description: 'Reprend les initiatives de Koro.',
      capability: 'autonomy.resume',
      defaultLevel: 'confirm',
      schema: z.object({}),
      summary: () => 'Reprendre les initiatives',
      run: async () => {
        await autonomy.resumeInitiatives('koro');
        return { resumed: true };
      },
    }),
  ];
}
