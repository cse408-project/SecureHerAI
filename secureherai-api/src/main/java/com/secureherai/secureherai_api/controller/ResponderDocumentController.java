package com.secureherai.secureherai_api.controller;

import com.secureherai.secureherai_api.service.PdfPreviews;
import com.secureherai.secureherai_api.service.ResponderDocumentService;
import lombok.RequiredArgsConstructor;
import org.springframework.core.io.ByteArrayResource;
import org.springframework.core.io.Resource;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;

import java.io.IOException;
import java.security.Principal;
import java.util.UUID;

@RestController
@RequestMapping("/api")
@RequiredArgsConstructor
public class ResponderDocumentController {
    public record Preview(String contentType, int pages) {}
    private final ResponderDocumentService documents;

    @GetMapping("/responder-application/document")
    public ResponseEntity<ResponderDocumentService.Document> mine(Principal principal) {
        return documents.find(owner(principal)).map(document -> ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(document))
                .orElseGet(() -> ResponseEntity.noContent().build());
    }

    @PostMapping(value = "/responder-application/document", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public ResponderDocumentService.Document upload(Principal principal, @RequestPart MultipartFile file,
            @RequestParam(defaultValue="false") boolean consent,
            @RequestParam(defaultValue="false") boolean compareFields) throws IOException {
        return documents.replace(owner(principal), file, consent, compareFields);
    }

    @DeleteMapping("/responder-application/document")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void remove(Principal principal) {
        documents.delete(owner(principal));
    }

    @GetMapping("/responder-application/document/preview")
    public ResponseEntity<Preview> ownerPreview(Principal principal) throws IOException {
        return preview(documents.read(owner(principal), owner(principal), false));
    }

    @GetMapping("/responder-application/document/content")
    public ResponseEntity<Resource> ownerContent(Principal principal, @RequestParam(required = false) Integer page) throws IOException {
        return content(documents.read(owner(principal), owner(principal), false), page);
    }

    @GetMapping("/admin/responder-applications/{applicant}/document/preview")
    public ResponseEntity<Preview> reviewerPreview(Principal principal, @PathVariable UUID applicant) throws IOException {
        return preview(documents.read(applicant, owner(principal), true));
    }

    @GetMapping("/admin/responder-applications/{applicant}/document/content")
    public ResponseEntity<Resource> reviewerContent(Principal principal, @PathVariable UUID applicant,
            @RequestParam(required = false) Integer page) throws IOException {
        return content(documents.read(applicant, owner(principal), true), page);
    }

    private static ResponseEntity<Preview> preview(ResponderDocumentService.Content content) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(new Preview(content.type(),
                content.type().equals("application/pdf") ? PdfPreviews.count(content.bytes()) : 0));
    }

    private static ResponseEntity<Resource> content(ResponderDocumentService.Content source, Integer page) throws IOException {
        if (page != null && !source.type().equals("application/pdf")) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        byte[] payload = page != null ? PdfPreviews.page(source.bytes(), page) : source.bytes();
        MediaType type = page != null ? MediaType.IMAGE_PNG : MediaType.parseMediaType(source.type());
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).header("X-Content-Type-Options", "nosniff")
                .contentType(type).body(new ByteArrayResource(payload));
    }

    private static UUID owner(Principal principal) {
        return UUID.fromString(principal.getName());
    }
}
