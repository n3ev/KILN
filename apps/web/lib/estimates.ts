import { PLAYBOOKS } from "@kiln/playbooks";
import { formatMicros } from "@kiln/ui/format";

export interface BuildEstimate { readonly duration: string; readonly cost: string; readonly costMicros: number }

/** Quoted from the playbook, so intake, the theatre and the run's budget cannot promise different things. */
export function estimateFor(match: { playbookId: string } | { archetype: string }): BuildEstimate | undefined {
  const playbook = PLAYBOOKS.find((item) => ("playbookId" in match ? item.id === match.playbookId : item.archetype === match.archetype));
  if (!playbook) return undefined;
  const hours = Math.floor(playbook.estimatedDurationMinutes / 60);
  const minutes = playbook.estimatedDurationMinutes % 60;
  return {
    duration: `about ${hours}h${minutes === 0 ? "" : ` ${minutes}m`}`,
    cost: formatMicros(playbook.estimatedCostMicros), costMicros: playbook.estimatedCostMicros,
  };
}
