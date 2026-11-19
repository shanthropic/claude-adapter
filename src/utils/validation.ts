// Request validation utilities
export interface ValidationError {
  field: string;
  message: string;
}

export interface ValidationResult {
  valid: boolean;
  errors: ValidationError[];
}

/**
 * Validate an incoming Anthropic Messages API request
 */
export function validateAnthropicRequest(body: unknown): ValidationResult {
  const errors: ValidationError[] = [];

  // Check if body is an object
  if (!body || typeof body !== 'object') {
    return { valid: false, errors: [{ field: 'body', message: 'Request body must be an object' }] };
  }

  const request = body as Record<string, unknown>;

  // Required field: model
  if (!request.model || typeof request.model !== 'string') {
    errors.push({ field: 'model', message: 'model is required and must be a string' });
  }

  // Required field: max_tokens
  if (request.max_tokens === undefined || typeof request.max_tokens !== 'number') {
    errors.push({ field: 'max_tokens', message: 'max_tokens is required and must be an integer' });
  } else if (!Number.isInteger(request.max_tokens) || request.max_tokens <= 0) {
    errors.push({ field: 'max_tokens', message: 'max_tokens must be a positive integer' });
  }

  // Required field: messages
  if (!request.messages) {
    errors.push({ field: 'messages', message: 'messages is required' });
  } else if (!Array.isArray(request.messages)) {
    errors.push({ field: 'messages', message: 'messages must be an array' });
  } else if (request.messages.length === 0) {
    errors.push({ field: 'messages', message: 'messages array cannot be empty' });
  } else {
    // Validate each message
    const messageErrors = validateMessages(request.messages);
    errors.push(...messageErrors);
  }

  // Optional field validations
  if (request.system !== undefined && typeof request.system !== 'string') {
    if (!Array.isArray(request.system)) {
      errors.push({ field: 'system', message: 'system must be a string or an array of text blocks' });
    } else {
      request.system.forEach((block, index) => {
        if (!block || typeof block !== 'object' || Array.isArray(block)) {
          errors.push({ field: `system[${index}]`, message: 'system block must be a text block' });
          return;
        }
        const systemBlock = block as Record<string, unknown>;
        if (systemBlock.type !== 'text' || typeof systemBlock.text !== 'string') {
          errors.push({ field: `system[${index}]`, message: 'system block must have type "text" and a string text value' });
        }
      });
    }
  }

  if (request.tools !== undefined) {
    if (!Array.isArray(request.tools)) {
      errors.push({ field: 'tools', message: 'tools must be an array' });
    } else {
      request.tools.forEach((tool, index) => {
        const field = `tools[${index}]`;
        if (!tool || typeof tool !== 'object' || Array.isArray(tool)) {
          errors.push({ field, message: 'tool must be an object' });
          return;
        }
        const definition = tool as Record<string, unknown>;
        if (typeof definition.name !== 'string' || definition.name.length === 0) {
          errors.push({ field: `${field}.name`, message: 'tool name is required and must be a non-empty string' });
        }
        if (!definition.input_schema || typeof definition.input_schema !== 'object' || Array.isArray(definition.input_schema)) {
          errors.push({ field: `${field}.input_schema`, message: 'tool input_schema is required and must be an object' });
        }
        if (definition.description !== undefined && typeof definition.description !== 'string') {
          errors.push({ field: `${field}.description`, message: 'tool description must be a string' });
        }
      });
    }
  }

  if (request.temperature !== undefined) {
    if (
      typeof request.temperature !== 'number' ||
      request.temperature < 0 ||
      request.temperature > 1
    ) {
      errors.push({
        field: 'temperature',
        message: 'temperature must be a number between 0 and 1',
      });
    }
  }

  if (request.top_p !== undefined) {
    if (typeof request.top_p !== 'number' || request.top_p < 0 || request.top_p > 1) {
      errors.push({ field: 'top_p', message: 'top_p must be a number between 0 and 1' });
    }
  }

  if (request.stream !== undefined && typeof request.stream !== 'boolean') {
    errors.push({ field: 'stream', message: 'stream must be a boolean' });
  }

  return { valid: errors.length === 0, errors };
}

/**
 * Validate message array structure
 */
function validateMessages(messages: unknown[]): ValidationError[] {
  const errors: ValidationError[] = [];

  for (let i = 0; i < messages.length; i++) {
    const msg = messages[i];

    if (!msg || typeof msg !== 'object') {
      errors.push({ field: `messages[${i}]`, message: 'message must be an object' });
      continue;
    }

    const message = msg as Record<string, unknown>;

    // Validate role - accept any string role for forward compatibility
    // Claude Code may introduce new roles (e.g., from session-start hooks)
    // The converter will map unknown roles to valid OpenAI roles downstream
    if (!message.role || typeof message.role !== 'string') {
      errors.push({
        field: `messages[${i}].role`,
        message: 'role is required and must be a string',
      });
    }

    // Validate content - allow missing/empty content for forward compatibility
    // Some message types (e.g., hook attachments) may have minimal content
    if (message.content !== undefined && message.content !== null) {
      if (typeof message.content !== 'string' && !Array.isArray(message.content)) {
        errors.push({
          field: `messages[${i}].content`,
          message: 'content must be a string or array',
        });
      } else if (Array.isArray(message.content)) {
        const contentErrors = validateContentBlocks(message.content, i);
        errors.push(...contentErrors);
      }
    }
  }

  return errors;
}

/**
 * Validate content blocks array
 */
function validateContentBlocks(blocks: unknown[], messageIndex: number): ValidationError[] {
  const errors: ValidationError[] = [];

  for (let j = 0; j < blocks.length; j++) {
    const block = blocks[j];

    if (!block || typeof block !== 'object') {
      errors.push({
        field: `messages[${messageIndex}].content[${j}]`,
        message: 'content block must be an object',
      });
      continue;
    }

    const contentBlock = block as Record<string, unknown>;

    if (!contentBlock.type || typeof contentBlock.type !== 'string') {
      errors.push({
        field: `messages[${messageIndex}].content[${j}].type`,
        message: 'content block type is required',
      });
    }
  }

  return errors;
}

/**
 * Format validation errors into a human-readable message
 */
export function formatValidationErrors(errors: ValidationError[]): string {
  return errors.map((e) => `${e.field}: ${e.message}`).join('; ');
}
