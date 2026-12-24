/**
 * The self-hosted libraries in vendor/ (see its README). A page loads them with
 * <script> tags, so each one can be missing: not every page has all of them,
 * and a deferred one is there only from DOMContentLoaded on.
 */
import type DOMPurifyModule from 'dompurify';
import type { HLJSApi } from 'highlight.js';
import type * as MarkedModule from 'marked';
import type JSZipConstructor from 'jszip';
import type QRCodeConstructor from 'qrcodejs';

declare global {
    var hljs: HLJSApi | undefined;
    var marked: typeof MarkedModule | undefined;
    var DOMPurify: typeof DOMPurifyModule | undefined;
    var JSZip: JSZipConstructor | undefined;
    var QRCode: typeof QRCodeConstructor | undefined;
}
