export const STATE_TO_NOTION_STATUS: Record<string, string> = {
  INTAKE: 'In Progress',
  RESEARCH: 'In Progress',
  PLANNING: 'In Progress',
  IMPLEMENTATION: 'In Progress',
  BLOCKED: 'In Progress',
  PR_CREATED: 'In Review',
  DONE: 'Done',
  ABANDONED: 'Not Started',
};

export const NOTION_STATUS_TO_STATE: Record<string, string> = {
  'Not Started': 'INTAKE',
  'In Progress': 'IMPLEMENTATION',
  'In Review': 'PR_CREATED',
  'Done': 'DONE',
};
