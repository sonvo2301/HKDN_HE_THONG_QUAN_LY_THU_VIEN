import { useRef, useState } from 'react';
import { sendMessageToAI, submitChatFeedback } from '../services/aiChatService';
import {
  createChatRequestId,
  createChatWelcomeMessage,
} from '../utils/chatbotHelpers';

/**
 * Custom hook dùng chung logic hội thoại AI cho mọi giao diện Chatbot
 * (popover ở màn hình lớn và fullscreen ở màn hình nhỏ).
 */
export function useLibraryChat({ messages: externalMessages, setMessages: externalSetMessages } = {}) {
  const [internalMessages, setInternalMessages] = useState(() => [createChatWelcomeMessage()]);
  const messages = externalMessages ?? internalMessages;
  const setMessages = externalSetMessages ?? setInternalMessages;

  const [inputMessage, setInputMessage] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const chatGenerationRef = useRef(0);

  const handleSendMessage = async (textToSend) => {
    const text = (textToSend ?? inputMessage).trim();
    if (!text || isLoading) return;

    const requestGen = chatGenerationRef.current;
    const userMsg = {
      id: `user-${Date.now()}`,
      role: 'user',
      text,
      timestamp: new Date(),
    };

    setMessages((prev) => [...prev, userMsg]);
    setInputMessage('');
    setIsLoading(true);

    try {
      const conversationHistory = messages
        .map((m) => ({
          role: m.role,
          text: m.text,
          isPrivate: m.isPrivate,
        }))
        .filter((message) => !message.isPrivate);

      const response = await sendMessageToAI(conversationHistory, text);
      if (chatGenerationRef.current !== requestGen) return;

      if (response?.isPrivate) {
        setMessages((prev) =>
          prev.map((message) =>
            message.id === userMsg.id ? { ...message, isPrivate: true } : message
          )
        );
      }

      setMessages((prev) => [
        ...prev,
        {
          id: `ai-${Date.now()}`,
          requestId: response?.requestId || createChatRequestId(),
          role: 'model',
          text: response?.text || '',
          matchedBooks: response?.matchedBooks,
          isFallback: response?.isFallback,
          isPrivate: response?.isPrivate,
          source: response?.source,
          generatedAt: response?.generatedAt,
          timestamp: new Date(),
        },
      ]);
    } catch {
      if (chatGenerationRef.current !== requestGen) return;
      setMessages((prev) => [
        ...prev,
        {
          id: `error-${Date.now()}`,
          requestId: createChatRequestId(),
          role: 'model',
          text: 'Xin lỗi bạn, có sự cố tạm thời khi xử lý tin nhắn. Bạn thử lại giúp mình nhé! 🙏',
          source: 'fallback',
          timestamp: new Date(),
        },
      ]);
    } finally {
      if (chatGenerationRef.current === requestGen) {
        setIsLoading(false);
      }
    }
  };

  const handleResetChat = () => {
    chatGenerationRef.current += 1;
    setIsLoading(false);
    setMessages([createChatWelcomeMessage()]);
  };

  const handleMessageFeedback = async (message, helpful) => {
    if (!message?.requestId || ['sending', 'sent'].includes(message.feedbackStatus)) {
      return;
    }
    setMessages((prev) =>
      prev.map((item) =>
        item.id === message.id ? { ...item, feedbackStatus: 'sending' } : item
      )
    );
    try {
      await submitChatFeedback({
        requestId: message.requestId,
        helpful,
        source: message.source || 'fallback',
      });
      setMessages((prev) =>
        prev.map((item) =>
          item.id === message.id
            ? { ...item, feedbackStatus: 'sent', helpful }
            : item
        )
      );
    } catch {
      setMessages((prev) =>
        prev.map((item) =>
          item.id === message.id ? { ...item, feedbackStatus: 'error' } : item
        )
      );
    }
  };

  return {
    messages,
    setMessages,
    inputMessage,
    setInputMessage,
    isLoading,
    handleSendMessage,
    handleResetChat,
    handleMessageFeedback,
  };
}

export default useLibraryChat;
