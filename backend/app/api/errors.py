from flask import Flask, jsonify
from werkzeug.exceptions import HTTPException


def register_error_handlers(app: Flask, jwt_manager) -> None:
    @app.errorhandler(400)
    def bad_request(err):
        return jsonify({"error": getattr(err, "description", "Cerere invalidă.")}), 400

    @app.errorhandler(404)
    def not_found(err):
        return jsonify({"error": "Resursa solicitată nu a fost găsită."}), 404

    @app.errorhandler(413)
    def payload_too_large(err):
        return jsonify({"error": "Fișierul încărcat depășește dimensiunea maximă permisă."}), 413

    @app.errorhandler(429)
    def rate_limited(err):
        return jsonify(
            {
                "error": "Prea multe încercări. Vă rugăm să așteptați înainte de a încerca din nou.",
                "code": "RATE_LIMITED",
            }
        ), 429

    @app.errorhandler(HTTPException)
    def handle_http_exception(err):
        return jsonify({"error": err.description}), err.code

    @app.errorhandler(Exception)
    def handle_unexpected_error(err):
        app.logger.exception("Unhandled server exception: %s", err)
        return jsonify({"error": "A apărut o eroare internă de server."}), 500

    @jwt_manager.unauthorized_loader
    def jwt_unauthorized(reason):
        return jsonify({"error": "Autentificare necesară.", "code": "UNAUTHORIZED", "detail": reason}), 401

    @jwt_manager.expired_token_loader
    def jwt_expired(jwt_header, jwt_payload):
        return jsonify({"error": "Sesiunea a expirat. Vă rugăm să vă reautentificați.", "code": "TOKEN_EXPIRED"}), 401

    @jwt_manager.invalid_token_loader
    def jwt_invalid(reason):
        return jsonify({"error": "Token de autentificare invalid.", "code": "INVALID_TOKEN", "detail": reason}), 401

    @jwt_manager.revoked_token_loader
    def jwt_revoked(jwt_header, jwt_payload):
        return jsonify({"error": "Sesiunea a fost revocată.", "code": "TOKEN_REVOKED"}), 401

    @jwt_manager.needs_fresh_token_loader
    def jwt_needs_fresh(jwt_header, jwt_payload):
        return jsonify({"error": "Reautentificare necesară.", "code": "FRESH_TOKEN_REQUIRED"}), 401
