// Tests for request validation utilities
import { validateAnthropicRequest, formatValidationErrors } from '../src/utils/validation';

describe('Request Validation', () => {
    describe('validateAnthropicRequest', () => {
        it('should validate a correct minimal request', () => {
            const request = {
                model: 'claude-4-opus',
                max_tokens: 1024,
                messages: [
                    { role: 'user', content: 'Hello' }
                ]
            };

            const result = validateAnthropicRequest(request);
            expect(result.valid).toBe(true);
            expect(result.errors).toHaveLength(0);
        });

        it('should reject null body', () => {
            const result = validateAnthropicRequest(null);
            expect(result.valid).toBe(false);
            expect(result.errors[0].field).toBe('body');
        });

        it('should reject missing model', () => {
            const request = {
                max_tokens: 1024,
                messages: [{ role: 'user', content: 'Hello' }]
            };

            const result = validateAnthropicRequest(request);
            expect(result.valid).toBe(false);
            expect(result.errors.some(e => e.field === 'model')).toBe(true);
        });

        it('should reject missing max_tokens', () => {
            const request = {
                model: 'claude-4-opus',
                messages: [{ role: 'user', content: 'Hello' }]
            };

            const result = validateAnthropicRequest(request);
            expect(result.valid).toBe(false);
            expect(result.errors.some(e => e.field === 'max_tokens')).toBe(true);
        });

        it('should reject negative max_tokens', () => {
            const request = {
                model: 'claude-4-opus',
                max_tokens: -1,
                messages: [{ role: 'user', content: 'Hello' }]
            };

            const result = validateAnthropicRequest(request);
            expect(result.valid).toBe(false);
            expect(result.errors.some(e => e.field === 'max_tokens')).toBe(true);
        });

        it.each([1.5, 0])('should reject non-positive or fractional max_tokens %p', max_tokens => {
            const result = validateAnthropicRequest({
                model: 'claude-4-opus', max_tokens, messages: [{ role: 'user', content: 'Hello' }]
            });
            expect(result.valid).toBe(false);
            expect(result.errors.some(e => e.field === 'max_tokens')).toBe(true);
        });

        it('should accept string system prompts and arrays of text blocks', () => {
            for (const system of ['Be concise', [{ type: 'text', text: 'Be concise' }]]) {
                const result = validateAnthropicRequest({
                    model: 'claude-4-opus', max_tokens: 10, system, messages: [{ role: 'user', content: 'Hello' }]
                });
                expect(result.valid).toBe(true);
            }
        });

        it('should reject malformed system prompts and tool definitions', () => {
            const systemResult = validateAnthropicRequest({
                model: 'claude-4-opus', max_tokens: 10, system: {}, messages: [{ role: 'user', content: 'Hello' }]
            });
            expect(systemResult.valid).toBe(false);

            const toolsResult = validateAnthropicRequest({
                model: 'claude-4-opus', max_tokens: 10, tools: [null], messages: [{ role: 'user', content: 'Hello' }]
            });
            expect(toolsResult.valid).toBe(false);
            expect(toolsResult.errors.some(e => e.field === 'tools[0]')).toBe(true);
        });

        it('should allow a tool without an optional description', () => {
            const result = validateAnthropicRequest({
                model: 'claude-4-opus', max_tokens: 10,
                tools: [{ name: 'lookup', input_schema: { type: 'object' } }],
                messages: [{ role: 'user', content: 'Hello' }]
            });
            expect(result.valid).toBe(true);
        });

        it('should reject missing messages field', () => {
            const request = {
                model: 'claude-4-opus',
                max_tokens: 1024
                // messages missing
            };

            const result = validateAnthropicRequest(request);
            expect(result.valid).toBe(false);
            expect(result.errors.some(e => e.field === 'messages')).toBe(true);
        });

        it('should reject non-array messages', () => {
            const request = {
                model: 'claude-4-opus',
                max_tokens: 1024,
                messages: 'not-an-array'
            };

            const result = validateAnthropicRequest(request);
            expect(result.valid).toBe(false);
            expect(result.errors.some(e => e.field === 'messages')).toBe(true);
        });

        it('should reject empty messages array', () => {
            const request = {
                model: 'claude-4-opus',
                max_tokens: 1024,
                messages: []
            };

            const result = validateAnthropicRequest(request);
            expect(result.valid).toBe(false);
            expect(result.errors.some(e => e.field === 'messages')).toBe(true);
        });

        it('should reject missing role', () => {
            const request = {
                model: 'claude-4-opus',
                max_tokens: 1024,
                messages: [{ content: 'Hello' }]
            };

            const result = validateAnthropicRequest(request);
            expect(result.valid).toBe(false);
            expect(result.errors.some(e => e.field.includes('role'))).toBe(true);
        });

        it('should accept unknown message roles for forward compatibility', () => {
            const request = {
                model: 'claude-4-opus',
                max_tokens: 1024,
                messages: [{ role: 'unknown_role', content: 'Hello' }]
            };

            const result = validateAnthropicRequest(request);
            expect(result.valid).toBe(true);
        });

        it('should accept messages with missing content', () => {
            const request = {
                model: 'claude-4-opus',
                max_tokens: 1024,
                messages: [{ role: 'user' }]
            };

            const result = validateAnthropicRequest(request);
            expect(result.valid).toBe(true);
        });

        it('should reject non-object message in array', () => {
            const request = {
                model: 'claude-4-opus',
                max_tokens: 1024,
                messages: ['not-an-object']
            };

            const result = validateAnthropicRequest(request);
            expect(result.valid).toBe(false);
            expect(result.errors.some(e => e.field.includes('messages['))).toBe(true);
        });

        it('should accept content as array', () => {
            const request = {
                model: 'claude-4-opus',
                max_tokens: 1024,
                messages: [
                    { role: 'user', content: [{ type: 'text', text: 'Hello' }] }
                ]
            };

            const result = validateAnthropicRequest(request);
            expect(result.valid).toBe(true);
        });

        it('should reject invalid content block without type', () => {
            const request = {
                model: 'claude-4-opus',
                max_tokens: 1024,
                messages: [
                    { role: 'user', content: [{ text: 'Hello' }] }
                ]
            };

            const result = validateAnthropicRequest(request);
            expect(result.valid).toBe(false);
            expect(result.errors.some(e => e.field.includes('type'))).toBe(true);
        });

        it('should reject invalid content type (number)', () => {
            const request = {
                model: 'claude-4-opus',
                max_tokens: 1024,
                messages: [
                    { role: 'user', content: 123 }
                ]
            };

            const result = validateAnthropicRequest(request);
            expect(result.valid).toBe(false);
            expect(result.errors.some(e => e.field.includes('content'))).toBe(true);
        });

        it('should reject non-object content block', () => {
            const request = {
                model: 'claude-4-opus',
                max_tokens: 1024,
                messages: [
                    { role: 'user', content: ['not-an-object'] }
                ]
            };

            const result = validateAnthropicRequest(request);
            expect(result.valid).toBe(false);
            expect(result.errors.some(e => e.field.includes('content['))).toBe(true);
        });

        it('should validate optional temperature range', () => {
            const invalidRequest = {
                model: 'claude-4-opus',
                max_tokens: 1024,
                temperature: 2.0,
                messages: [{ role: 'user', content: 'Hello' }]
            };

            const result = validateAnthropicRequest(invalidRequest);
            expect(result.valid).toBe(false);
            expect(result.errors.some(e => e.field === 'temperature')).toBe(true);
        });

        it('should validate optional top_p range', () => {
            const invalidRequest = {
                model: 'claude-4-opus',
                max_tokens: 1024,
                top_p: -0.5,
                messages: [{ role: 'user', content: 'Hello' }]
            };

            const result = validateAnthropicRequest(invalidRequest);
            expect(result.valid).toBe(false);
            expect(result.errors.some(e => e.field === 'top_p')).toBe(true);
        });

        it.each(['high', 1.5])('should reject invalid top_p value %p', (topP) => {
            const result = validateAnthropicRequest({
                model: 'claude-4-opus',
                max_tokens: 1024,
                top_p: topP,
                messages: [{ role: 'user', content: 'Hello' }]
            });

            expect(result.valid).toBe(false);
            expect(result.errors.some(e => e.field === 'top_p')).toBe(true);
        });

        it('should validate stream must be boolean', () => {
            const invalidRequest = {
                model: 'claude-4-opus',
                max_tokens: 1024,
                stream: 'yes',
                messages: [{ role: 'user', content: 'Hello' }]
            };

            const result = validateAnthropicRequest(invalidRequest);
            expect(result.valid).toBe(false);
            expect(result.errors.some(e => e.field === 'stream')).toBe(true);
        });
    });

    describe('formatValidationErrors', () => {
        it('should format single error', () => {
            const errors = [{ field: 'model', message: 'is required' }];
            const result = formatValidationErrors(errors);
            expect(result).toBe('model: is required');
        });

        it('should format multiple errors with semicolons', () => {
            const errors = [
                { field: 'model', message: 'is required' },
                { field: 'max_tokens', message: 'must be positive' }
            ];
            const result = formatValidationErrors(errors);
            expect(result).toBe('model: is required; max_tokens: must be positive');
        });
    });
});
