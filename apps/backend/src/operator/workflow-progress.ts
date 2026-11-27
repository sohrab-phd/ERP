export type WorkflowStageState = 'completed' | 'current' | 'upcoming' | 'blocked' | 'failed';

/** Apply the same accessible business-state vocabulary to every operational flow. */
export function workflowStage(element: HTMLElement, state: WorkflowStageState) {
  element.dataset.stageState = state;
  element.removeAttribute('aria-current');
  delete element.dataset.complete;
  if (state === 'current') element.setAttribute('aria-current', 'step');
  if (state === 'completed') element.dataset.complete = 'true';
}

export function workflowProgress(
  label: string,
  stages: readonly { label: string; state: WorkflowStageState }[],
) {
  const list = document.createElement('ol');
  list.className = 'workflow-progress';
  list.setAttribute('aria-label', label);
  for (const stage of stages) {
    const item = document.createElement('li');
    item.textContent = stage.label;
    workflowStage(item, stage.state);
    list.append(item);
  }
  return list;
}
