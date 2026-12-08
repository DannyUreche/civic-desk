// CivicDesk notification-service: consumes case events from RabbitMQ and sends
// email + in-app notifications. Phase 1: only the health endpoint.

var builder = WebApplication.CreateBuilder(args);

builder.Services.AddHealthChecks();

var app = builder.Build();

app.MapHealthChecks("/health");

app.Run();

// Exposes the implicit Program class to WebApplicationFactory in the test project.
public partial class Program;
