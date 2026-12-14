package com.secureherai.secureherai_api.websocket;

import com.secureherai.secureherai_api.security.SessionAccess;
import org.springframework.context.event.EventListener;
import org.springframework.messaging.Message;
import org.springframework.messaging.MessageChannel;
import org.springframework.messaging.simp.SimpMessageHeaderAccessor;
import org.springframework.messaging.simp.SimpMessageType;
import org.springframework.messaging.simp.stomp.StompCommand;
import org.springframework.messaging.simp.stomp.StompHeaderAccessor;
import org.springframework.messaging.support.ChannelInterceptor;
import org.springframework.messaging.support.MessageHeaderAccessor;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.messaging.SessionDisconnectEvent;

import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;

@Component
public class WebSocketAuthInterceptor implements ChannelInterceptor {
    static final String HANDSHAKE_TOKEN = WebSocketAuthInterceptor.class.getName() + ".token";
    private static final Set<String> QUEUES = Set.of(
            "/user/queue/emergency-alerts", "/user/queue/emergency-updates", "/user/queue/notifications");

    private final SessionAccess sessions;
    private final Map<String, String> connections = new ConcurrentHashMap<>();

    public WebSocketAuthInterceptor(SessionAccess sessions) {
        this.sessions = sessions;
    }

    @Override
    public Message<?> preSend(Message<?> message, MessageChannel channel) {
        var headers = MessageHeaderAccessor.getAccessor(message, StompHeaderAccessor.class);
        if (headers == null || headers.getCommand() == null) return message;
        var command = headers.getCommand();
        String id = headers.getSessionId();
        if (StompCommand.CONNECT.equals(command) || StompCommand.STOMP.equals(command)) {
            String token = bearer(headers.getFirstNativeHeader("Authorization"));
            if (token == null && headers.getSessionAttributes() != null) {
                token = (String) headers.getSessionAttributes().remove(HANDSHAKE_TOKEN);
            }
            var user = sessions.authenticate(token)
                    .orElseThrow(() -> new AccessDeniedException("Sign in to connect."));
            connections.put(id, token);
            headers.setUser(UsernamePasswordAuthenticationToken.authenticated(
                    user.getId().toString(), null, user.getAuthorities()));
        } else if (StompCommand.SUBSCRIBE.equals(command)) {
            if (headers.getUser() == null || headers.getDestination() == null || !QUEUES.contains(headers.getDestination())
                    || sessions.authenticate(connections.get(id)).isEmpty()) {
                throw new AccessDeniedException("Subscription is unavailable.");
            }
        } else if (StompCommand.SEND.equals(command)) {
            throw new AccessDeniedException("Use the authenticated HTTP API to update an alert.");
        }
        return message;
    }

    Message<?> authorizeDelivery(Message<?> message) {
        var headers = message.getHeaders();
        if (SimpMessageHeaderAccessor.getMessageType(headers) != SimpMessageType.MESSAGE) return message;
        String id = SimpMessageHeaderAccessor.getSessionId(headers);
        return id != null && sessions.authenticate(connections.get(id)).isPresent() ? message : null;
    }

    @EventListener
    void disconnected(SessionDisconnectEvent event) {
        connections.remove(event.getSessionId());
    }

    static String bearer(String header) {
        return header != null && header.startsWith("Bearer ") ? header.substring(7) : null;
    }
}
