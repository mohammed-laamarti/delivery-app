package com.delivery.delivery_app.controller;

import com.delivery.delivery_app.dto.AccountUpdateRequest;
import com.delivery.delivery_app.dto.UserDto;
import com.delivery.delivery_app.service.AccountService;
import io.jsonwebtoken.Claims;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** The connected admin's own account. Never takes an id from the request: it acts only on the token's user. */
@RestController
@RequestMapping("/api/account")
@PreAuthorize("hasRole('ADMIN')")
public class AccountController {
    private final AccountService accountService;

    public AccountController(AccountService accountService) { this.accountService = accountService; }

    @GetMapping
    public UserDto me(Authentication authentication) {
        return accountService.getProfile(userId(authentication));
    }

    @PutMapping
    public UserDto update(@RequestBody AccountUpdateRequest request, Authentication authentication) {
        return accountService.update(userId(authentication), request);
    }

    /** The phone in the token's subject may be outdated after a change; the user id is not. */
    private static Long userId(Authentication authentication) {
        return ((Claims) authentication.getDetails()).get("userId", Long.class);
    }
}
