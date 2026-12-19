package com.secureherai.secureherai_api.entity;

import com.secureherai.secureherai_api.enums.AlertStatus;
import jakarta.persistence.*;
import org.hibernate.annotations.CreationTimestamp;
import org.hibernate.annotations.UpdateTimestamp;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDateTime;
import java.util.UUID;

@Entity
@Table(name = "alerts", uniqueConstraints = @UniqueConstraint(columnNames = {"user_id", "client_request_id"}))
public class Alert {
    @Column(nullable = false)
    private boolean generated;

    @Transient
    private UUID reportId;
    public UUID getReportId() { return reportId; }
    public void setReportId(UUID value) { reportId = value; }

    public boolean isGenerated() { return generated; }

    @Id
    @GeneratedValue(strategy = GenerationType.AUTO)
    private UUID id;

    @Column(name = "user_id", nullable = false)
    private UUID userId;

    @Column(name = "client_request_id")
    private UUID clientRequestId;

    public UUID getClientRequestId() { return clientRequestId; }

    public void setClientRequestId(UUID clientRequestId) { this.clientRequestId = clientRequestId; }

    @Column(precision = 9, scale = 6)
    private BigDecimal latitude;

    @Column(precision = 9, scale = 6)
    private BigDecimal longitude;

    private Instant locationObservedAt;

    private String address;

    @Column(name = "trigger_method", nullable = false)
    private String triggerMethod; // manual, voice, automatic

    @Column(name = "alert_message")
    private String alertMessage;

    @Column(name = "audio_recording")
    private String audioRecording; // URL reference to stored audio

    @CreationTimestamp
    @Column(name = "triggered_at", nullable = false)
    private LocalDateTime triggeredAt;

    @Column(nullable = false)
    @Enumerated(EnumType.STRING)
    private AlertStatus status = AlertStatus.ACTIVE; // active, canceled, resolved, expired

    @Column(name = "verification_status")
    private String verificationStatus = "pending"; // pending, verified, rejected

    // Severity and incident classification (AI-analyzed)
    @Column(name = "severity")
    private String severity = "MEDIUM"; // CRITICAL, HIGH, MEDIUM, LOW

    @Column(name = "incident_type")
    private String incidentType = "other"; // emergency, assault, harassment, theft, accident, other

    @Column(name = "emotion_detected")
    private String emotionDetected; // happy, sad, angry, neutral, fearful, anxious

    @Column(name = "ai_summary", columnDefinition = "TEXT")
    private String aiSummary; // AI-generated summary of the situation (max 200 chars from AI)

    // Poke feature fields
    @Column(name = "poke_count")
    private Integer pokeCount = 0; // Number of times alert has been poked

    @Column(name = "last_poked_at")
    private LocalDateTime lastPokedAt; // When alert was last poked

    @Column(name = "canceled_at")
    private LocalDateTime canceledAt;

    @Column(name = "resolved_at")
    private LocalDateTime resolvedAt;

    @Column(name = "deleted_at")
    private LocalDateTime deletedAt;

    @UpdateTimestamp
    @Column(name = "updated_at")
    private LocalDateTime updatedAt;

    // Constructors
    public Alert() {
    }

    public Alert(UUID userId, BigDecimal latitude, BigDecimal longitude, String triggerMethod) {
        this.userId = userId;
        this.latitude = latitude;
        this.longitude = longitude;
        this.triggerMethod = triggerMethod;
    }

    public Alert(UUID userId, BigDecimal latitude, BigDecimal longitude, String address,
            String triggerMethod, String alertMessage) {
        this.userId = userId;
        this.latitude = latitude;
        this.longitude = longitude;
        this.address = address;
        this.triggerMethod = triggerMethod;
        this.alertMessage = alertMessage;
    }

    // Getters and Setters
    public UUID getId() {
        return id;
    }

    public void setId(UUID id) {
        this.id = id;
    }

    public UUID getUserId() {
        return userId;
    }

    public void setUserId(UUID userId) {
        this.userId = userId;
    }

    public BigDecimal getLatitude() {
        return latitude;
    }

    public void setLatitude(BigDecimal latitude) {
        this.latitude = latitude;
    }

    public BigDecimal getLongitude() {
        return longitude;
    }

    public void setLongitude(BigDecimal longitude) {
        this.longitude = longitude;
    }

    public Instant getLocationObservedAt() {
        return locationObservedAt;
    }

    public void setLocationObservedAt(Instant locationObservedAt) {
        this.locationObservedAt = locationObservedAt;
    }

    public String getAddress() {
        return address;
    }

    public void setAddress(String address) {
        this.address = address;
    }

    public String getTriggerMethod() {
        return triggerMethod;
    }

    public void setTriggerMethod(String triggerMethod) {
        this.triggerMethod = triggerMethod;
    }

    public String getAlertMessage() {
        return alertMessage;
    }

    public void setAlertMessage(String alertMessage) {
        this.alertMessage = alertMessage;
    }

    public String getAudioRecording() {
        return audioRecording;
    }

    public void setAudioRecording(String audioRecording) {
        this.audioRecording = audioRecording;
    }

    public LocalDateTime getTriggeredAt() {
        return triggeredAt;
    }

    public void setTriggeredAt(LocalDateTime triggeredAt) {
        this.triggeredAt = triggeredAt;
    }

    public AlertStatus getStatus() {
        return status;
    }

    public void setStatus(AlertStatus status) {
        this.status = status;
    }

    public String getVerificationStatus() {
        return verificationStatus;
    }

    public void setVerificationStatus(String verificationStatus) {
        this.verificationStatus = verificationStatus;
    }

    public LocalDateTime getCanceledAt() {
        return canceledAt;
    }

    public void setCanceledAt(LocalDateTime canceledAt) {
        this.canceledAt = canceledAt;
    }

    public LocalDateTime getResolvedAt() {
        return resolvedAt;
    }

    public void setResolvedAt(LocalDateTime resolvedAt) {
        this.resolvedAt = resolvedAt;
    }

    public LocalDateTime getDeletedAt() {
        return deletedAt;
    }

    public void setDeletedAt(LocalDateTime deletedAt) {
        this.deletedAt = deletedAt;
    }

    public LocalDateTime getUpdatedAt() {
        return updatedAt;
    }

    public void setUpdatedAt(LocalDateTime updatedAt) {
        this.updatedAt = updatedAt;
    }

    // Severity and incident classification getters/setters
    public String getSeverity() {
        return severity;
    }

    public void setSeverity(String severity) {
        this.severity = severity;
    }

    public String getIncidentType() {
        return incidentType;
    }

    public void setIncidentType(String incidentType) {
        this.incidentType = incidentType;
    }

    public String getEmotionDetected() {
        return emotionDetected;
    }

    public void setEmotionDetected(String emotionDetected) {
        this.emotionDetected = emotionDetected;
    }

    public String getAiSummary() {
        return aiSummary;
    }

    public void setAiSummary(String aiSummary) {
        this.aiSummary = aiSummary;
    }

    public Integer getPokeCount() {
        return pokeCount;
    }

    public void setPokeCount(Integer pokeCount) {
        this.pokeCount = pokeCount;
    }

    public LocalDateTime getLastPokedAt() {
        return lastPokedAt;
    }

    public void setLastPokedAt(LocalDateTime lastPokedAt) {
        this.lastPokedAt = lastPokedAt;
    }
}
