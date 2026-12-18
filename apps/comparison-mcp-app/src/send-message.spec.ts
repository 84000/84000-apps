import { createMessageSender } from './send-message';

describe('createMessageSender', () => {
  it('posts the text as one user message', async () => {
    const sendMessage = jest.fn().mockResolvedValue({});

    await expect(
      createMessageSender({ sendMessage })('decisions'),
    ).resolves.toBe(true);
    expect(sendMessage).toHaveBeenCalledWith({
      role: 'user',
      content: [{ type: 'text', text: 'decisions' }],
    });
  });

  it.each([
    ['refuses it', jest.fn().mockResolvedValue({ isError: true })],
    ['throws', jest.fn().mockRejectedValue(new Error('denied'))],
  ])('reports false when the host %s', async (_, sendMessage) => {
    await expect(createMessageSender({ sendMessage })('x')).resolves.toBe(
      false,
    );
  });
});
