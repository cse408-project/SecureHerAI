package com.secureherai.secureherai_api.service;

import com.secureherai.secureherai_api.dto.auth.AuthRequest;
import com.secureherai.secureherai_api.dto.auth.AuthResponse;
import com.secureherai.secureherai_api.entity.User;
import com.secureherai.secureherai_api.entity.Responder;
import com.secureherai.secureherai_api.repository.UserRepository;
import com.secureherai.secureherai_api.repository.ResponderRepository;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;

import java.time.LocalDate;
import java.time.format.DateTimeParseException;
import java.util.Optional;
import java.util.UUID;

@Service
public class UserService {

    @Autowired
    private UserRepository userRepository;
    @Autowired
    private StoredMediaService media;
    @Autowired
    private JwtService jwtService;
    @Autowired
    private ResponderRepository responderRepository;
    @Autowired
    private SettingsService settingsService;

    public Object getProfile(UUID userId) {
        
        Optional<User> userOpt = userRepository.findById(userId);
        
        if (userOpt.isEmpty()) {
            return new AuthResponse.Error("User not found");
        }
        
        User user = userOpt.get();
        
        // Get user settings
        com.secureherai.secureherai_api.entity.Settings userSettings = settingsService.getUserSettings(userId);
        
        AuthResponse.Profile.UserProfile userProfile = new AuthResponse.Profile.UserProfile(
            user.getId().toString(),
            user.getFullName(),
            user.getEmail(),
            user.getPhone(),
            user.getProfilePicture(),
            user.getDateOfBirth(),
            userSettings.getEmailAlerts(),
            userSettings.getSmsAlerts(),
            userSettings.getPushNotifications(),
            user.getRole().toString()
        );
        
        // Set the settings directly
        AuthResponse.Profile.UserSettings settingsDto = new AuthResponse.Profile.UserSettings(
            userSettings.getEmailAlerts(),
            userSettings.getSmsAlerts(),
            userSettings.getPushNotifications(),
            userSettings.getSosKeyword()
        );
        userProfile.setSettings(settingsDto);
        userProfile.setOccupation(user.getOccupation());
        if (user.getRole() == User.Role.USER) {
            userProfile.setSuggestedService(ResponderApplicationService.suggestedService(user.getOccupation()));
        }
        userProfile.setWorkAddress(user.getWorkAddress());
        userProfile.setWorkLatitude(user.getWorkLatitude());
        userProfile.setWorkLongitude(user.getWorkLongitude());
        userProfile.setDeletionRequiresPassword(user.requiresPasswordForDeletion());
        userProfile.setEmailVerified(Boolean.TRUE.equals(user.getIsVerified()));
        if (user.getGoogleSubject() != null || "GOOGLE".equalsIgnoreCase(user.getOauthProvider())) {
            userProfile.setGoogleLinked(true);
        } else if (user.getFirebaseUid() == null) {
            userProfile.setGoogleLinked(false);
        }
        // Older Firebase bindings need a provider lookup only when opening Settings.

        // If user is a responder, include responder-specific information
        if (user.getRole() == User.Role.RESPONDER) {
            Optional<Responder> responderOpt = responderRepository.findByUserId(userId);
            if (responderOpt.isPresent()) {
                Responder responder = responderOpt.get();
                AuthResponse.Profile.UserProfile.ResponderInfo responderInfo = 
                    new AuthResponse.Profile.UserProfile.ResponderInfo(
                        responder.getResponderType().toString(),
                        responder.getBadgeNumber(),
                        responder.getBranchName(),
                        responder.getAddress(),
                        user.getCurrentLatitude(), // Get location from User entity
                        user.getCurrentLongitude(), // Get location from User entity
                        responder.getStatus().toString(),
                        responder.getIsActive(),
                        responder.getLastStatusUpdate()
                    );
                responderInfo.setWorkLatitude(responder.getWorkLatitude());
                responderInfo.setWorkLongitude(responder.getWorkLongitude());
                userProfile.setResponderInfo(responderInfo);
            }
        }
        
        return new AuthResponse.Profile(userProfile);
    }

    public Object updateProfile(UUID userId, AuthRequest.UpdateProfile request) {
        Optional<User> userOpt = userRepository.findById(userId);
        
        if (userOpt.isEmpty()) {
            return new AuthResponse.Error("User not found");
        }
        
        User user = userOpt.get();
        Responder responder = null;
        if (user.getRole() == User.Role.RESPONDER) {
            responder = responderRepository.findByUserId(userId).orElse(null);
            if (responder == null) return new AuthResponse.Error("Responder profile not found");
            if (changed(request.getResponderType(), responder.getResponderType().name())
                    || changed(request.getBadgeNumber(), responder.getBadgeNumber())
                    || changed(request.getBranchName(), responder.getBranchName())
                    || changed(request.getAddress(), responder.getAddress())) {
                return new AuthResponse.Error("Submit changes from Responder details in Settings.");
            }
        }
        
        if (request.getOccupation() != null) {
            user.setOccupation(request.getOccupation().isBlank() ? null : request.getOccupation().strip());
        }
        if (Boolean.TRUE.equals(request.getClearWorkplace())) {
            user.setWorkLatitude(null);
            user.setWorkLongitude(null);
            user.setWorkAddress(null);
        } else if (request.getWorkLatitude() != null || request.getWorkLongitude() != null || request.getWorkAddress() != null) {
            if (request.getWorkAddress() == null || request.getWorkAddress().isBlank()
                    || request.getWorkLatitude() == null || request.getWorkLongitude() == null
                    || !(Math.abs(request.getWorkLatitude()) <= 90 && Math.abs(request.getWorkLongitude()) <= 180)) {
                return new AuthResponse.Error("Choose your workplace on the map and enter an address.");
            }
            user.setWorkLatitude(request.getWorkLatitude());
            user.setWorkLongitude(request.getWorkLongitude());
            user.setWorkAddress(request.getWorkAddress().strip());
        }

        if (request.getFullName() != null && !request.getFullName().trim().isEmpty()) {
            user.setFullName(request.getFullName().trim());
        }
        
        if (Boolean.TRUE.equals(request.getClearPhoneNumber())) {
            user.setPhone(null);
        } else if (request.getPhoneNumber() != null && !request.getPhoneNumber().isBlank()) {
            String phone = request.getPhoneNumber().strip();
            if (!phone.equals(user.getPhone())) {
                String bangladeshNumber = ContactSmsService.bangladeshMobile(phone);
                phone = bangladeshNumber == null ? phone.replaceAll("[\\s()-]", "") : bangladeshNumber;
                if (!phone.matches("\\+[1-9]\\d{8,14}")) {
                    return new AuthResponse.Error("Enter a Bangladeshi mobile number or a phone number with its country code.");
                }
                Optional<User> existingUser = userRepository.findByPhone(phone);
                if (existingUser.isPresent() && !existingUser.get().getId().equals(userId)) {
                    return new AuthResponse.Error("Phone number already in use");
                }
                user.setPhone(phone);
            }
        }
        
        if (request.getProfilePicture() != null) {
            String profilePictureUrl = request.getProfilePicture().trim();
            
            if (profilePictureUrl.startsWith("/api/media/")) {
                if (media.find(profilePictureUrl).filter(file -> userId.equals(file.owner())
                        && file.type().startsWith("image/")).isEmpty()) {
                    return new AuthResponse.Error("Choose a photo you uploaded.");
                }
            } else if (!profilePictureUrl.isEmpty()) {
                if (!profilePictureUrl.startsWith("http://") && !profilePictureUrl.startsWith("https://")) {
                    return new AuthResponse.Error("Profile picture must be a valid URL starting with http:// or https://");
                }
                
                // Additional basic URL validation
                try {
                    new java.net.URL(profilePictureUrl);
                } catch (java.net.MalformedURLException e) {
                    return new AuthResponse.Error("Invalid profile picture URL format");
                }
            }
            
            user.setProfilePicture(profilePictureUrl.isEmpty() ? null : profilePictureUrl);
        }
        
        // Update date of birth if provided
        if (request.getDateOfBirth() != null && !request.getDateOfBirth().trim().isEmpty()) {
            try {
                // Parse the date and set it
                LocalDate dateOfBirth = LocalDate.parse(request.getDateOfBirth());
                user.setDateOfBirth(dateOfBirth);
            } catch (DateTimeParseException e) {
                return new AuthResponse.Error("Invalid date format. Use YYYY-MM-DD format.");
            }
        }
        
        // Update notification preferences using Settings service if provided
        if (request.getEmailAlerts() != null || request.getSmsAlerts() != null || request.getPushNotifications() != null) {
            settingsService.updateNotificationPreferences(
                userId, 
                request.getEmailAlerts(), 
                request.getSmsAlerts(), 
                request.getPushNotifications()
            );
        }
        
        if (responder != null && request.getStatus() != null) {
            try {
                responder.setStatus(Responder.Status.valueOf(request.getStatus().toUpperCase(java.util.Locale.ROOT)));
            } catch (IllegalArgumentException e) {
                return new AuthResponse.Error("Invalid status. Must be AVAILABLE, BUSY, or OFF_DUTY");
            }
            responderRepository.save(responder);
        }
        
        // Update current location if provided (for both regular users and responders)
        if (request.getCurrentLatitude() != null && request.getCurrentLongitude() != null) {
            user.setCurrentLatitude(java.math.BigDecimal.valueOf(request.getCurrentLatitude()));
            user.setCurrentLongitude(java.math.BigDecimal.valueOf(request.getCurrentLongitude()));
            user.setLastLocationUpdate(java.time.LocalDateTime.now());
        }
        
        userRepository.save(user);
        
        return new AuthResponse.Success("Profile updated successfully");
    }

    private static boolean changed(String supplied, String current) {
        return supplied != null && !supplied.isBlank() && !supplied.strip().equalsIgnoreCase(current);
    }

    public Object updateLocation(UUID userId, Double latitude, Double longitude) {
        Optional<User> userOpt = userRepository.findById(userId);
        if (userOpt.isEmpty()) {
            return new AuthResponse.Error("User not found");
        }
        
        User user = userOpt.get();
        
        System.out.println("Updating location for user: " + user.getFullName() + 
            " (ID: " + user.getId() + ") to lat: " + latitude + ", lon: " + longitude);

        // Update location
        user.setCurrentLatitude(java.math.BigDecimal.valueOf(latitude));
        user.setCurrentLongitude(java.math.BigDecimal.valueOf(longitude));
        user.setLastLocationUpdate(java.time.LocalDateTime.now());
        
        userRepository.save(user);
        
        return new AuthResponse.Success("Location updated successfully");
    }
}
