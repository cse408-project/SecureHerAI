package com.secureherai.secureherai_api.controller;

import com.secureherai.secureherai_api.dto.auth.AuthRequest;
import com.secureherai.secureherai_api.dto.auth.AuthResponse;
import com.secureherai.secureherai_api.service.AuthService;
import com.secureherai.secureherai_api.service.JwtService;
import jakarta.validation.Valid;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import com.secureherai.secureherai_api.security.WebSession;
import com.secureherai.secureherai_api.security.SessionAccess;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;


@RestController
@RequestMapping("/api/auth")
public class AuthController {

    @Autowired
    private AuthService authService;
    
    @Autowired
    private JwtService jwtService;

    @Autowired
    private SessionAccess sessions;

    @PostMapping("/login")
    public ResponseEntity<Object> login(@Valid @RequestBody AuthRequest.Login request) {
        Object response = authService.login(request);
        
        if (response instanceof AuthResponse.Error) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).body(response);
        }
        
        return ResponseEntity.ok(response);
    }

    @PostMapping("/register")
    public ResponseEntity<Object> register(@Valid @RequestBody AuthRequest.Register request) {
        Object response = authService.register(request);
        
        if (response instanceof AuthResponse.Error) {
            AuthResponse.Error error = (AuthResponse.Error) response;
            if (error.getError().contains("already")) {
                return ResponseEntity.status(HttpStatus.CONFLICT).body(response);
            }
            return ResponseEntity.badRequest().body(response);
        }
        
        return ResponseEntity.status(HttpStatus.CREATED).body(response);
    }

    @PostMapping("/forgot-password")
    public ResponseEntity<Object> forgotPassword(@Valid @RequestBody AuthRequest.ForgotPassword request) {
        Object response = authService.forgotPassword(request);
        
        if (response instanceof AuthResponse.Error) {
            return ResponseEntity.status(HttpStatus.NOT_FOUND).body(response);
        }
        
        return ResponseEntity.ok(response);
    }

    @PostMapping("/reset-password")
    public ResponseEntity<Object> resetPassword(@Valid @RequestBody AuthRequest.ResetPassword request) {
        Object response = authService.resetPassword(request);
        
        if (response instanceof AuthResponse.Error) {
            return ResponseEntity.badRequest().body(response);
        }
        
        return ResponseEntity.ok(response);
    }

    @PostMapping("/verify-login-code")
    public ResponseEntity<Object> verifyLoginCode(@Valid @RequestBody AuthRequest.VerifyLoginCode request, HttpServletRequest servletRequest, HttpServletResponse servletResponse) {
        Object response = authService.verifyLoginCode(request);
        if (response instanceof AuthResponse.Success success && success.getToken() != null
                && "web".equals(servletRequest.getHeader(WebSession.CLIENT_HEADER))) {
            WebSession.set(servletRequest, servletResponse, success.getToken());
            success.setToken(null);
        }
        
        if (response instanceof AuthResponse.Error) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).body(response);
        }
        
        return ResponseEntity.ok(response);
    }
    
    @PostMapping("/logout")
    public ResponseEntity<Void> logout(HttpServletRequest request, HttpServletResponse response) {
        String header = request.getHeader("Authorization");
        if (header != null && header.startsWith("Bearer ")) sessions.revoke(header.substring(7));
        WebSession.set(request, response, "");
        return ResponseEntity.noContent().build();
    }

    @DeleteMapping("/delete-account")
    public ResponseEntity<Object> deleteAccount(@Valid @RequestBody AuthRequest.DeleteAccount request, 
                                               @RequestHeader("Authorization") String authHeader) {
        try {
            // Extract JWT token from Authorization header
            String token = authHeader.substring(7); // Remove "Bearer " prefix
            String userEmail = jwtService.extractEmail(token);
            
            if (userEmail == null || !jwtService.isTokenValid(token)) {
                return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
                    .body(new AuthResponse.Error("Invalid or expired token"));
            }
            
            Object response = authService.deleteAccount(request, userEmail);
            
            if (response instanceof AuthResponse.Error) {
                AuthResponse.Error error = (AuthResponse.Error) response;
                if (error.getError().contains("password") || error.getError().contains("confirmation")) {
                    return ResponseEntity.badRequest().body(response);
                }
                return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR).body(response);
            }
            
            return ResponseEntity.ok(response);
            
        } catch (Exception e) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
                .body(new AuthResponse.Error("Invalid authorization header"));
        }
    }
}
