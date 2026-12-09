using Amazon.S3;
using Amazon.S3.Model;
using DocumentService.Api.Configuration;
using Microsoft.Extensions.Options;

namespace DocumentService.Api.Documents;

/// <summary>Binary storage of documents. S3 API, so MinIO locally and any S3 service in the cloud.</summary>
public interface IDocumentStorage
{
    Task PutAsync(string key, Stream content, string contentType, CancellationToken ct);

    Task<Stream> GetAsync(string key, CancellationToken ct);

    Task DeleteAsync(string key, CancellationToken ct);
}

public sealed class S3DocumentStorage(IAmazonS3 s3, IOptions<StorageOptions> options) : IDocumentStorage
{
    private readonly string _bucket = options.Value.Bucket;

    public async Task PutAsync(string key, Stream content, string contentType, CancellationToken ct)
    {
        await s3.PutObjectAsync(new PutObjectRequest
        {
            BucketName = _bucket,
            Key = key,
            InputStream = content,
            ContentType = contentType,
            AutoCloseStream = false,
        }, ct);
    }

    public async Task<Stream> GetAsync(string key, CancellationToken ct)
    {
        var response = await s3.GetObjectAsync(_bucket, key, ct);
        return response.ResponseStream;
    }

    public async Task DeleteAsync(string key, CancellationToken ct)
    {
        await s3.DeleteObjectAsync(_bucket, key, ct);
    }
}
