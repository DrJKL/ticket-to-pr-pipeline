export class PipelineAPIError extends Error {
  constructor(
    public status: number,
    message: string
  ) {
    super(message);
    this.name = 'PipelineAPIError';
  }
}
