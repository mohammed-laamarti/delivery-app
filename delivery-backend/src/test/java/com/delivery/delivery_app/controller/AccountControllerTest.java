package com.delivery.delivery_app.controller;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.delivery.delivery_app.dto.AccountUpdateRequest;
import com.delivery.delivery_app.dto.UserDto;
import com.delivery.delivery_app.enums.Role;
import com.delivery.delivery_app.security.JwtService;
import com.delivery.delivery_app.service.AccountService;
import io.jsonwebtoken.Claims;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;

class AccountControllerTest {
    private static final String PHONE = "0600000000";
    private final AccountService service = mock(AccountService.class);
    private final AccountController controller = new AccountController(service);
    private final UserDto profile = new UserDto(7L, "Administrateur", PHONE, Role.ADMIN, true);

    @Test
    void readsTheAccountOfTheTokenUserId() {
        when(service.getProfile(7L)).thenReturn(profile);

        assertSame(profile, controller.me(authentication(7L, "ADMIN")));
        verify(service).getProfile(7L);
    }

    @Test
    void updatesOnlyTheTokenUserId() {
        var request = new AccountUpdateRequest("Karim", "0611223344", "admin123", "nouveau1");
        when(service.update(7L, request)).thenReturn(profile);

        assertSame(profile, controller.update(request, authentication(7L, "ADMIN")));
        verify(service).update(7L, request);
    }

    @Test
    void isAnAdminOnlyAccountPath() throws NoSuchMethodException {
        assertArrayEquals(new String[] { "/api/account" },
                AccountController.class.getAnnotation(RequestMapping.class).value());
        assertEquals("hasRole('ADMIN')", AccountController.class.getAnnotation(PreAuthorize.class).value());
        assertNotNull(AccountController.class.getMethod("me", Authentication.class).getAnnotation(GetMapping.class));
        var update = AccountController.class.getMethod("update", AccountUpdateRequest.class, Authentication.class);
        assertNotNull(update.getAnnotation(PutMapping.class));
        assertNotNull(update.getParameters()[0].getAnnotation(RequestBody.class));
    }

    /** Built like JwtAuthenticationFilter: the principal is the phone number, the claims are the details. */
    private Authentication authentication(Long userId, String role) {
        JwtService jwtService = new JwtService("account-controller-test-signing-key-2026-xyz", 60_000L);
        Claims claims = jwtService.parse(jwtService.generate(userId, PHONE, role));
        var authentication = new UsernamePasswordAuthenticationToken(claims.getSubject(), null,
                List.of(new SimpleGrantedAuthority("ROLE_" + claims.get("role", String.class))));
        authentication.setDetails(claims);
        return authentication;
    }
}
