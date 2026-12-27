using System.Globalization;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace WatchTogether.Infrastructure.Persistence;

public sealed class FirebaseTaskMapConverter<T> : JsonConverter<Dictionary<string, T>>
{
    public override Dictionary<string, T> Read(ref Utf8JsonReader reader, Type typeToConvert, JsonSerializerOptions options)
    {
        var result = new Dictionary<string, T>(StringComparer.Ordinal);
        if (reader.TokenType == JsonTokenType.StartArray)
        {
            var index = 0;
            while (reader.Read() && reader.TokenType != JsonTokenType.EndArray)
            {
                if (reader.TokenType != JsonTokenType.Null)
                    result.Add(index.ToString(CultureInfo.InvariantCulture), JsonSerializer.Deserialize<T>(ref reader, options)!);
                index++;
            }
            if (reader.TokenType != JsonTokenType.EndArray) throw new JsonException("Görev ilerlemesi eksik.");
            return result;
        }
        if (reader.TokenType != JsonTokenType.StartObject) throw new JsonException("Görev ilerlemesi geçersiz.");
        while (reader.Read() && reader.TokenType != JsonTokenType.EndObject)
        {
            if (reader.TokenType != JsonTokenType.PropertyName) throw new JsonException("Görev anahtarı geçersiz.");
            var key = reader.GetString()!;
            if (key.Length > 1 && key[0] == 't' &&
                int.TryParse(key.AsSpan(1), NumberStyles.None, CultureInfo.InvariantCulture, out _))
                key = key[1..];
            if (!reader.Read()) throw new JsonException("Görev ilerlemesi eksik.");
            if (reader.TokenType == JsonTokenType.Null) continue;
            if (!result.TryAdd(key, JsonSerializer.Deserialize<T>(ref reader, options)!))
                throw new JsonException("Görev anahtarı tekrar ediyor.");
        }
        if (reader.TokenType != JsonTokenType.EndObject) throw new JsonException("Görev ilerlemesi eksik.");
        return result;
    }

    public override void Write(Utf8JsonWriter writer, Dictionary<string, T> value, JsonSerializerOptions options)
    {
        writer.WriteStartObject();
        foreach (var (key, item) in value)
        {
            writer.WritePropertyName("t" + key);
            JsonSerializer.Serialize(writer, item, options);
        }
        writer.WriteEndObject();
    }
}
