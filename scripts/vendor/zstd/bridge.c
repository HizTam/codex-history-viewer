#include <stdint.h>
#include <zstd.h>
#include <zstd_errors.h>

/* Keep the WASM ABI independent of the layout of Zstandard's native structs. */
size_t chv_zstd_decode(ZSTD_DCtx *context, const void *input, uint32_t input_size,
                       void *output, uint32_t output_size, uint32_t positions[2]) {
    ZSTD_inBuffer source = { input, input_size, 0 };
    ZSTD_outBuffer destination = { output, output_size, 0 };
    size_t remaining = ZSTD_decompressStream(context, &destination, &source);
    positions[0] = (uint32_t)source.pos;
    positions[1] = (uint32_t)destination.pos;
    return remaining;
}

size_t chv_zstd_reset(ZSTD_DCtx *context) {
    size_t status = ZSTD_DCtx_reset(context, ZSTD_reset_session_and_parameters);
    if (ZSTD_isError(status)) {
        return status;
    }
    /* Match the history reader's established 128 MiB window limit. */
    return ZSTD_DCtx_setParameter(context, ZSTD_d_windowLogMax, 27);
}

int chv_zstd_limit_error(size_t status) {
    ZSTD_ErrorCode error = ZSTD_getErrorCode(status);
    return error == ZSTD_error_frameParameter_windowTooLarge || error == ZSTD_error_memory_allocation;
}
