package com.secureherai.secureherai_api.service;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.secureherai.secureherai_api.dto.auth.AuthRequest;
import com.secureherai.secureherai_api.dto.auth.AuthResponse;
import com.secureherai.secureherai_api.entity.Responder;
import com.secureherai.secureherai_api.entity.User;
import com.secureherai.secureherai_api.repository.AlertRepository;
import com.secureherai.secureherai_api.repository.AlertResponderRepository;
import com.secureherai.secureherai_api.repository.DeviceTokenRepository;
import com.secureherai.secureherai_api.repository.FavoritePlaceRepository;
import com.secureherai.secureherai_api.repository.IncidentReportRepository;
import com.secureherai.secureherai_api.repository.NotificationRepository;
import com.secureherai.secureherai_api.repository.ReportEvidenceRepository;
import com.secureherai.secureherai_api.repository.ResponderRepository;
import com.secureherai.secureherai_api.repository.SettingsRepository;
import com.secureherai.secureherai_api.repository.TrustedContactRepository;
import com.secureherai.secureherai_api.repository.UserRepository;

@Service
@Transactional
public class AuthService {
    @Autowired
    private UserRepository userRepository;

    @Autowired
    private ResponderRepository responderRepository;

    @Autowired
    private TrustedContactRepository trustedContactRepository;

    @Autowired
    private AlertRepository alertRepository;

    @Autowired
    private NotificationRepository notificationRepository;

    @Autowired
    private IncidentReportRepository incidentReportRepository;

    @Autowired
    private ReportEvidenceRepository reportEvidenceRepository;

    @Autowired
    private SettingsRepository settingsRepository;

    @Autowired
    private FavoritePlaceRepository favoritePlaceRepository;

    @Autowired
    private AlertResponderRepository alertResponderRepository;

    @Autowired
    private DeviceTokenRepository deviceTokenRepository;

    @Autowired
    private PasswordEncoder passwordEncoder;

    @Autowired
    private JwtService jwtService;

    @Autowired
    private EmailService emailService;

    @Autowired
    private FirebaseAccountDeletion firebaseDeletion;

    public Object login(AuthRequest.Login request) {
        Optional<User> userOpt = userRepository.findByEmail(request.getEmail().strip().toLowerCase(java.util.Locale.ROOT));

        if (userOpt.isEmpty()) {
            return new AuthResponse.Error("Invalid email or password");
        }

        User user = userOpt.get();

        // Check if user registered with Google OAuth
        if ("GOOGLE".equals(user.getOauthProvider())) {
            return new AuthResponse.Error("This email is registered with Google. Please sign in with Google instead.");
        }

        if (!passwordEncoder.matches(request.getPassword(), user.getPasswordHash())) {
            return new AuthResponse.Error("Invalid email or password");
        }

        // Generate 6-digit login code
        String loginCode = String.format("%06d", new java.security.SecureRandom().nextInt(1_000_000));
        user.setLoginCode(loginCode);
        user.setLoginCodeExpiry(LocalDateTime.now().plusMinutes(10)); // Code expires in 10 minutes

        userRepository.save(user);

        // Send login code email
        try {
            emailService.sendLoginCodeEmail(user.getEmail(), user.getFullName(), loginCode);
            return new AuthResponse.Success("Login code sent to your email. Please check your inbox.");
        } catch (Exception e) {
            // Clear the login code if email fails
            user.setLoginCode(null);
            user.setLoginCodeExpiry(null);
            userRepository.save(user);
            return new AuthResponse.Error("Failed to send login code. Please try again later.");
        }
    }

    @Transactional(rollbackFor = Exception.class)
    public Object register(AuthRequest.Register request) {
        // Check if email already exists
        Optional<User> existingUser = userRepository.findByEmail(request.getEmail().strip().toLowerCase(java.util.Locale.ROOT));
        if (existingUser.isPresent()) {
            User user = existingUser.get();
            if ("GOOGLE".equals(user.getOauthProvider())) {
                return new AuthResponse.Error(
                        "This email is registered with Google. Please sign in with Google instead.");
            } else {
                return new AuthResponse.Error("Email already registered");
            }
        }

        // Check if phone already exists
        if (userRepository.existsByPhone(request.getPhoneNumber())) {
            return new AuthResponse.Error("Phone number already registered");
        }
        // Validate role
        String role = request.getRole();
        if (role == null || role.isEmpty()) {
            return new AuthResponse.Error("Role is required. Must be USER or RESPONDER");
        }

        role = role.toUpperCase(java.util.Locale.ROOT);
        if ("RESPONDER".equals(role)) return new AuthResponse.Error("Responder access requires approval.");
        if (!role.equals("USER") && !role.equals("RESPONDER")) {
            return new AuthResponse.Error("Invalid role. Must be USER or RESPONDER");
        }

        // If registering as responder, validate responder-specific fields
        if (role.equals("RESPONDER")) {
            if (request.getResponderType() == null || request.getResponderType().isEmpty()) {
                return new AuthResponse.Error("Responder type is required for responder registration");
            }

            if (request.getBadgeNumber() == null || request.getBadgeNumber().isEmpty()) {
                return new AuthResponse.Error("Badge number is required for responder registration");
            }

            // Validate responder type
            String responderType = request.getResponderType().toUpperCase();
            if (!isValidResponderType(responderType)) {
                return new AuthResponse.Error(
                        "Invalid responder type. Must be POLICE, MEDICAL, FIRE, SECURITY, or OTHER");
            }

            // Check if badge number already exists
            if (responderRepository.existsByBadgeNumber(request.getBadgeNumber())) {
                return new AuthResponse.Error("Badge number already registered");
            }
        }

        // Create new user
        User user = new User();
        user.setFullName(request.getFullName());
        user.setEmail(request.getEmail().strip().toLowerCase(java.util.Locale.ROOT));
        user.setPhone(request.getPhoneNumber());
        user.setPasswordHash(passwordEncoder.encode(request.getPassword()));
        user.setRole(User.Role.valueOf(role));

        if (request.getDateOfBirth() != null && !request.getDateOfBirth().isEmpty()) {
            try {
                user.setDateOfBirth(LocalDate.parse(request.getDateOfBirth(), DateTimeFormatter.ISO_LOCAL_DATE));
            } catch (Exception e) {
                return new AuthResponse.Error("Invalid date format. Use YYYY-MM-DD");
            }
        }

        // Save user first to get the ID
        user = userRepository.save(user);

        // If registering as responder, create responder record
        if (role.equals("RESPONDER")) {
            try {
                Responder responder = new Responder();
                responder.setUser(user); // This will handle the mapping with @MapsId
                responder.setResponderType(Responder.ResponderType.valueOf(request.getResponderType().toUpperCase()));
                responder.setBadgeNumber(request.getBadgeNumber());

                // Set new fields if provided
                if (request.getBranchName() != null && !request.getBranchName().trim().isEmpty()) {
                    responder.setBranchName(request.getBranchName().trim());
                }
                if (request.getAddress() != null && !request.getAddress().trim().isEmpty()) {
                    responder.setAddress(request.getAddress().trim());
                }

                responderRepository.save(responder);
            } catch (Exception e) {
                // Log the error
                System.err.println("Error creating responder: " + e.getMessage());
                e.printStackTrace();
                // Return error response
                return new AuthResponse.Error("Failed to create responder profile: " + e.getMessage());
            }
        }

        // Set location in User entity (for both regular users and responders)
        if (request.getCurrentLatitude() != null && request.getCurrentLongitude() != null) {
            user.setCurrentLatitude(java.math.BigDecimal.valueOf(request.getCurrentLatitude()));
            user.setCurrentLongitude(java.math.BigDecimal.valueOf(request.getCurrentLongitude()));
            user.setLastLocationUpdate(java.time.LocalDateTime.now());
        }

        // Send welcome email with verification instructions
        try {
            emailService.sendWelcomeEmail(user.getEmail(), user.getFullName());

            // For responders, send additional information
            if (role.equals("RESPONDER")) {
                // You can add a specialized email for responders here
                // emailService.sendResponderWelcomeEmail(user.getEmail(), user.getFullName());
            }
        } catch (Exception e) {
            // Log but don't fail registration if email fails
            System.err.println("Failed to send welcome email: " + e.getMessage());
        }

        return new AuthResponse.Success("User registered successfully");
    }

    private boolean isValidResponderType(String responderType) {
        try {
            Responder.ResponderType.valueOf(responderType);
            return true;
        } catch (IllegalArgumentException e) {
            return false;
        }
    }

    public Object forgotPassword(AuthRequest.ForgotPassword request) {
        Optional<User> userOpt = userRepository.findByEmail(request.getEmail().strip().toLowerCase(java.util.Locale.ROOT));

        if (userOpt.isEmpty()) {
            return new AuthResponse.Error("Email not found");
        }

        User user = userOpt.get();

        // Generate reset token
        String resetToken = UUID.randomUUID().toString();
        user.setResetToken(resetToken);
        user.setResetTokenExpiry(LocalDateTime.now().plusHours(1)); // Token expires in 1 hour

        userRepository.save(user);

        // Send password reset email
        try {
            emailService.sendPasswordResetEmail(user.getEmail(), resetToken);
            return new AuthResponse.Success("Password reset instructions sent to your email");
        } catch (Exception e) {
            // Reset the token fields if email fails
            user.setResetToken(null);
            user.setResetTokenExpiry(null);
            userRepository.save(user);
            return new AuthResponse.Error("Failed to send reset email. Please try again later.");
        }
    }

    public Object resetPassword(AuthRequest.ResetPassword request) {
        if (request.getToken() == null || request.getToken().trim().isEmpty()) {
            return new AuthResponse.Error("Reset token is required");
        }

        if (request.getNewPassword() == null || request.getNewPassword().length() < 8) {
            return new AuthResponse.Error("Password must be at least 8 characters long");
        }

        Optional<User> userOpt = userRepository.findByResetToken(request.getToken());

        if (userOpt.isEmpty()) {
            return new AuthResponse.Error("Invalid or expired token");
        }

        User user = userOpt.get();

        // Check if token has expired
        if (user.getResetTokenExpiry() == null || user.getResetTokenExpiry().isBefore(LocalDateTime.now())) {
            // Clear expired token
            user.setResetToken(null);
            user.setResetTokenExpiry(null);
            userRepository.save(user);
            return new AuthResponse.Error("Invalid or expired token");
        }

        // Update password and clear reset token
        user.setPasswordHash(passwordEncoder.encode(request.getNewPassword()));
        user.setResetToken(null);
        user.setResetTokenExpiry(null);

        userRepository.save(user);

        return new AuthResponse.Success("Password reset successful");
    }

    public Object verifyLoginCode(AuthRequest.VerifyLoginCode request) {
        if (request.getLoginCode() == null || request.getLoginCode().trim().isEmpty()) {
            return new AuthResponse.Error("Login code is required");
        }

        Optional<User> userOpt = userRepository.findByEmail(request.getEmail().strip().toLowerCase(java.util.Locale.ROOT));

        if (userOpt.isEmpty()) {
            return new AuthResponse.Error("Invalid email or login code");
        }

        User user = userOpt.get();

        // Check if login code exists and matches
        if (user.getLoginCode() == null || !user.getLoginCode().equals(request.getLoginCode().trim())) {
            return new AuthResponse.Error("Invalid email or login code");
        }

        // Check if login code has expired
        if (user.getLoginCodeExpiry() == null || user.getLoginCodeExpiry().isBefore(LocalDateTime.now())) {
            // Clear expired login code
            user.setLoginCode(null);
            user.setLoginCodeExpiry(null);
            userRepository.save(user);
            return new AuthResponse.Error("Login code has expired. Please request a new login code.");
        }

        // Login code is valid, clear it and generate JWT token
        user.setLoginCode(null);
        user.setLoginCodeExpiry(null);

        // Verification temporarily handled in-memory only
        // We'll consider any account as verified once they've logged in successfully
        user.setIsVerified(true);

        userRepository.save(user);

        String token = jwtService.generateToken(user);
        return new AuthResponse.Success(token, user.getId().toString(), user.getFullName(), user.getRole().name());
    }

    @Transactional(rollbackFor = Exception.class)
    public Object deleteAccount(AuthRequest.DeleteAccount request, String currentUserEmail) {
        try {
            // Find the user
            Optional<User> userOpt = userRepository.findByEmail(currentUserEmail);
            if (userOpt.isEmpty()) {
                return new AuthResponse.Error("User not found");
            }

            User user = userRepository.lockById(userOpt.get().getId()).orElse(null);
            if (user == null) return new AuthResponse.Error("User not found");

            // Check confirmation text
            if (!"DELETE MY ACCOUNT".equals(request.getConfirmationText())) {
                return new AuthResponse.Error("Confirmation text must be exactly 'DELETE MY ACCOUNT'");
            }

            if (user.requiresPasswordForDeletion()) {
                String password = request.getPassword();
                if (password == null || password.isBlank() || !passwordEncoder.matches(password, user.getPasswordHash())) {
                    return new AuthResponse.Error("Enter the correct account password");
                }
            }

            // Delete associated data in correct order to avoid foreign key constraints

            // 1. Delete trusted contacts (they reference user)
            trustedContactRepository.deleteByUserId(user.getId());

            // 2. Delete favorite places (they reference user)
            favoritePlaceRepository.deleteByUserId(user.getId());

            // 3. Delete alert responders where user is responder
            alertResponderRepository.deleteByResponderId(user.getId());

            // 4. Get alert IDs for this user and delete alert_responders for those alerts
            List<UUID> alertIds = alertRepository.findAlertIdsByUserId(user.getId());
            for (UUID alertId : alertIds) {
                alertResponderRepository.deleteByAlertId(alertId);
            }

            // 5. Delete alerts (they reference user)
            alertRepository.deleteByUserId(user.getId());

            // 6. Delete associated responder record if exists
            if (user.getRole() == User.Role.RESPONDER) {
                responderRepository.deleteByUserId(user.getId());
            }

            // 7. Delete notifications (they reference both user and alerts)
            notificationRepository.deleteByUserId(user.getId());

            // 8. Delete device tokens (they reference user)
            deviceTokenRepository.deleteByUserId(user.getId());

            // 9. Delete report evidence (they reference incident reports)
            reportEvidenceRepository.deleteByUploaderId(user.getId());
            // First get all user's incident reports to delete their evidence
            List<UUID> userReportIds = incidentReportRepository.findByUserId(user.getId())
                    .stream()
                    .map(report -> report.getId())
                    .toList();

            // Delete evidence for each report
            for (UUID reportId : userReportIds) {
                reportEvidenceRepository.deleteByReportId(reportId);
            }

            // 10. Delete incident reports (they reference user)
            incidentReportRepository.deleteByUserId(user.getId());

            // 11. Delete user settings (they reference user)
            settingsRepository.deleteByUserId(user.getId());

            if (user.getFirebaseUid() != null) firebaseDeletion.enqueue(user.getFirebaseUid());
            userRepository.delete(user);

            // Send account deletion confirmation email
            try {
                emailService.sendAccountDeletionConfirmation(user.getEmail(), user.getFullName());
            } catch (Exception e) {
                // Log error but don't fail the deletion
                System.err.println("Failed to send account deletion confirmation email: " + e.getMessage());
            }

            return new AuthResponse.Success("Account deleted successfully");

        } catch (Exception e) {
            org.springframework.transaction.interceptor.TransactionAspectSupport.currentTransactionStatus().setRollbackOnly();
            System.err.println("Error deleting account: " + e.getClass().getSimpleName());
            return new AuthResponse.Error("Failed to delete account. Please try again.");
        }
    }
}
