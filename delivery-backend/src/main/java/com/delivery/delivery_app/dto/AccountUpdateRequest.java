package com.delivery.delivery_app.dto;

/** Changes to the connected account. A blank newPassword keeps the current one. */
public record AccountUpdateRequest(String name, String phone, String currentPassword, String newPassword) {
}
