namespace DocumentService.Api;

/// <summary>Source-generated log messages.</summary>
internal static partial class Log
{
    [LoggerMessage(Level = LogLevel.Warning, Message = "AI classifier unavailable ({Reason}); using the heuristic classifier")]
    public static partial void ClassifierUnavailable(this ILogger logger, Exception? exception, string reason);

    [LoggerMessage(Level = LogLevel.Warning, Message = "AI assistant unavailable ({Reason}); using the keyword rules")]
    public static partial void AssistantUnavailable(this ILogger logger, Exception? exception, string reason);

    [LoggerMessage(Level = LogLevel.Warning, Message = "Copilot unavailable ({Reason}); the clerk sees the rule-based points only")]
    public static partial void CopilotUnavailable(this ILogger logger, Exception? exception, string reason);

    [LoggerMessage(Level = LogLevel.Information, Message = "Pre-check of case {CaseId}: {Count} document(s) analyzed")]
    public static partial void CaseAnalyzed(this ILogger logger, Guid caseId, int count);

    [LoggerMessage(Level = LogLevel.Error, Message = "Pre-check of document {DocumentId} failed")]
    public static partial void DocumentAnalysisFailed(this ILogger logger, Exception exception, Guid documentId);

    [LoggerMessage(Level = LogLevel.Warning, Message = "Image not decoded for OCR: {ContentType} header unreadable or too large ({Width} x {Height})")]
    public static partial void ImageNotDecoded(this ILogger logger, string contentType, int width, int height);

    [LoggerMessage(Level = LogLevel.Warning, Message = "PDF of {Length} bytes not read: its streams decode to more than {Budget} bytes")]
    public static partial void PdfNotDecoded(this ILogger logger, int length, long budget);

    [LoggerMessage(Level = LogLevel.Error, Message = "Dossier check of a file for requirement {RequirementId} failed")]
    public static partial void DossierCheckFailed(this ILogger logger, Exception exception, Guid requirementId);

    [LoggerMessage(Level = LogLevel.Information, Message = "Consuming {Queue}")]
    public static partial void Consuming(this ILogger logger, string queue);

    [LoggerMessage(Level = LogLevel.Warning, Message = "RabbitMQ unavailable; retrying in 5 seconds")]
    public static partial void BrokerUnavailable(this ILogger logger, Exception exception);

    [LoggerMessage(Level = LogLevel.Error, Message = "Could not handle message {MessageId}; sent to the dead-letter queue")]
    public static partial void MessageDeadLettered(this ILogger logger, Exception exception, string? messageId);

    [LoggerMessage(Level = LogLevel.Warning, Message = "Attempt {Attempt} at message {MessageId} failed; trying again")]
    public static partial void MessageRetrying(this ILogger logger, Exception exception, string? messageId, int attempt);

    [LoggerMessage(Level = LogLevel.Information, Message = "Account erased: {Documents} documents and {Applications} job applications deleted")]
    public static partial void AccountErased(this ILogger logger, int documents, int applications);

    [LoggerMessage(Level = LogLevel.Warning, Message = "Certificate PDF {Key} was not recorded and could not be removed")]
    public static partial void CertificatePdfNotRemoved(this ILogger logger, Exception exception, string key);

    [LoggerMessage(Level = LogLevel.Warning, Message = "No CERTIFICATE_SIGNING_KEY: certificates are signed with a temporary key {Fingerprint} that changes on restart")]
    public static partial void TemporarySigningKey(this ILogger logger, string fingerprint);
}
