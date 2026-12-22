# History and token-cache persistence

History appends and explicit clear use cooperative exclusive sidecar locks and same-directory temporary files. Contention rejects immediately; retry after the other writer finishes. No automatic stale-lock stealing: stop all writers (including watch processes), verify no process is using the file, then manually remove the corresponding `.netblip-lock` sidecar. Orphan `.netblip-*.tmp` files may be removed after all writers stop. Do not remove locks while any writer is active.

History mutation rejects input or serialized output above 16 MiB. Public loadHistory remains unrestricted. Corrupt or non-array history is preserved on append. Archive the original file while all writers are stopped, then select a new history path or explicitly clear the old file. No automatic eviction. Clear does not parse existing contents.

Token-cache reads and writes are bounded to 64 KiB and failures are best effort. Rejected-token deletion compares under the same mutation lock. Existing TTL and refresh behavior remain unchanged.

New files use POSIX mode 0600 and newly created directories 0700, subject to platform behavior; Windows inherits ACLs. Existing file mode is not preserved on replacement. Final symlinks and multiple hard links are rejected for mutations. Parent paths are resolved; case aliases and hostile concurrent directory changes are not guaranteed safe. Use one consistent path in a trusted local directory. Older clients and other noncooperating writers are outside the guarantee. Network filesystems are not supported by these guarantees.

File data is flushed before rename; directory metadata is not flushed. Atomic visibility on supported local filesystems is not a universal power-loss durability guarantee. A cleanup error after rename can report failure after the replacement committed. No truncate-in-place fallback.

Mutation reads reject invalid UTF-8 and history numbers that parse as non-finite values, preserving the original bytes. Public loadHistory retains its existing behavior. History mutation targets ending in `.netblip-lock` or matching `.netblip-<UUID>.tmp` are reserved (case-insensitive, including trailing dot/space aliases). Select a different history path; if recovering an existing file with a reserved name, stop all writers and copy it to a non-reserved path before attempting mutation. Public reads remain available.
