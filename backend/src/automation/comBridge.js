const fs = require('fs');
const os = require('os');
const path = require('path');
const { sea, isSea } = require('../utils/runtimePaths');

let koffi;
if (process.env.SAP_KOFFI_ROOT) {
  Object.defineProperty(process, 'resourcesPath', {
    value: process.env.SAP_KOFFI_ROOT,
    configurable: true,
    writable: true,
  });
  koffi = require('koffi/indirect');
} else if (isSea) {
  const nativeRoot = path.join(os.tmpdir(), 'sap-monitor-native');
  const destDir = path.join(nativeRoot, 'koffi', `${process.platform}_${process.arch}`);
  const destFile = path.join(destDir, 'koffi.node');
  const assetBuf = Buffer.from(sea.getRawAsset('koffi.node'));
  if (!fs.existsSync(destFile) || fs.statSync(destFile).size !== assetBuf.length) {
    fs.mkdirSync(destDir, { recursive: true });
    fs.writeFileSync(destFile, assetBuf);
  }
  if (!process.resourcesPath) {
    process.resourcesPath = nativeRoot;
  }
  koffi = require('koffi/indirect');
} else {
  koffi = require('koffi');
}

const ole32 = koffi.load('ole32.dll');
const oleaut32 = koffi.load('oleaut32.dll');

// Win32 / COM APIs
const CoInitializeEx = ole32.func('int __stdcall CoInitializeEx(void *pvReserved, uint32 dwCoInit)');
const CLSIDFromString = ole32.func('int __stdcall CLSIDFromString(str16 lpsz, void *pclsid)');
const CLSIDFromProgID = ole32.func('int __stdcall CLSIDFromProgID(str16 lpszProgID, void *pclsid)');
const CoCreateInstance = ole32.func(
  'int __stdcall CoCreateInstance(void *rclsid, void *pUnkOuter, uint32 dwClsContext, void *riid, _Out_ void **ppv)'
);
const CoGetObject = ole32.func(
  'int __stdcall CoGetObject(str16 pszName, void *pBindOptions, void *riid, _Out_ void **ppv)'
);

const SysAllocString = oleaut32.func('void* __stdcall SysAllocString(str16 psz)');
const SysFreeString = oleaut32.func('void __stdcall SysFreeString(void *bstrString)');
const SysStringLen = oleaut32.func('uint32 __stdcall SysStringLen(void *bstrString)');
const VariantInit = oleaut32.func('void __stdcall VariantInit(void *pvarg)');
const VariantClear = oleaut32.func('int __stdcall VariantClear(void *pvarg)');

// IDispatch vtable prototypes
const ProtoRelease = koffi.proto('uint32 __stdcall IDispatch_Release(void *This)');
const ProtoGetIDsOfNames = koffi.proto(
  'int __stdcall IDispatch_GetIDsOfNames(void *This, void *riid, void **rgszNames, uint32 cNames, uint32 lcid, _Out_ int32 *rgDispId)'
);
const ProtoInvoke = koffi.proto(
  'int __stdcall IDispatch_Invoke(void *This, int32 dispIdMember, void *riid, uint32 lcid, uint16 wFlags, void *pDispParams, void *pVarResult, void *pExcepInfo, _Out_ uint32 *puArgErr)'
);

const COINIT_APARTMENTTHREADED = 0x2;
const CLSCTX_ALL = 0x17;
const LOCALE_USER_DEFAULT = 0x0400;

const DISPATCH_METHOD = 0x1;
const DISPATCH_PROPERTYGET = 0x2;
const DISPATCH_PROPERTYPUT = 0x4;
const DISPID_PROPERTYPUT = -3;

const VT_EMPTY = 0;
const VT_NULL = 1;
const VT_I2 = 2;
const VT_I4 = 3;
const VT_R4 = 4;
const VT_R8 = 5;
const VT_BSTR = 8;
const VT_DISPATCH = 9;
const VT_ERROR = 10;
const VT_BOOL = 11;
const VT_I1 = 16;
const VT_UI1 = 17;
const VT_UI2 = 18;
const VT_UI4 = 19;
const VT_I8 = 20;
const VT_UI8 = 21;
const VT_INT = 22;
const VT_UINT = 23;

const VARIANT_SIZE = 24; // x64 sizeof(VARIANT)
const DISPPARAMS_SIZE = 24; // x64 sizeof(DISPPARAMS)
const EXCEPINFO_SIZE = 64; // x64 sizeof(EXCEPINFO)

// Initialize COM STA (ignore RPC_E_CHANGED_MODE 0x80010106 if already initialized)
CoInitializeEx(null, COINIT_APARTMENTTHREADED);

const IID_NULL = Buffer.alloc(16);
const IID_IDispatch = Buffer.alloc(16);
CLSIDFromString('{00020400-0000-0000-C000-000000000046}', IID_IDispatch);

function getVtableFn(pDisp, index, proto) {
  const vtablePtr = koffi.decode(pDisp, 'void*');
  const fnPtr = koffi.decode(vtablePtr, index * 8, 'void*');
  return koffi.decode(fnPtr, proto);
}

function bstrToJs(bstrPtr) {
  if (!bstrPtr) return '';
  const len = SysStringLen(bstrPtr);
  if (len === 0) return '';
  return koffi.decode(bstrPtr, 'char16', len);
}

function makeWidePtrBuffer(str) {
  const buf = Buffer.from(`${str}\0`, 'utf16le');
  return buf;
}

function encodeVariant(buf, offset, val) {
  VariantInit(buf.subarray(offset, offset + VARIANT_SIZE));
  if (val === null || val === undefined) {
    buf.writeUInt16LE(VT_EMPTY, offset);
    return null;
  }
  if (typeof val === 'boolean') {
    buf.writeUInt16LE(VT_BOOL, offset);
    buf.writeInt16LE(val ? -1 : 0, offset + 8);
    return null;
  }
  if (typeof val === 'number') {
    if (Number.isInteger(val) && val >= -2147483648 && val <= 2147483647) {
      buf.writeUInt16LE(VT_I4, offset);
      buf.writeInt32LE(val, offset + 8);
    } else {
      buf.writeUInt16LE(VT_R8, offset);
      buf.writeDoubleLE(val, offset + 8);
    }
    return null;
  }
  if (typeof val === 'string') {
    const bstr = SysAllocString(val);
    buf.writeUInt16LE(VT_BSTR, offset);
    koffi.encode(buf, offset + 8, 'void*', bstr);
    return bstr;
  }
  if (val && val.__comPtr) {
    buf.writeUInt16LE(VT_DISPATCH, offset);
    koffi.encode(buf, offset + 8, 'void*', val.__comPtr);
    return null;
  }
  // Fallback: stringify
  const bstr = SysAllocString(String(val));
  buf.writeUInt16LE(VT_BSTR, offset);
  koffi.encode(buf, offset + 8, 'void*', bstr);
  return bstr;
}

function decodeVariant(buf, fromPropGet = false) {
  const vt = buf.readUInt16LE(0);
  switch (vt) {
    case VT_EMPTY:
    case VT_NULL:
      return null;
    case VT_I2:
    case VT_I1:
      return buf.readInt16LE(8);
    case VT_I4:
    case VT_INT:
    case VT_ERROR:
      return buf.readInt32LE(8);
    case VT_UI1:
      return buf.readUInt8(8);
    case VT_UI2:
      return buf.readUInt16LE(8);
    case VT_UI4:
    case VT_UINT:
      return buf.readUInt32LE(8);
    case VT_I8:
      return Number(buf.readBigInt64LE(8));
    case VT_UI8:
      return Number(buf.readBigUInt64LE(8));
    case VT_R4:
      return buf.readFloatLE(8);
    case VT_R8:
      return buf.readDoubleLE(8);
    case VT_BOOL:
      return buf.readInt16LE(8) !== 0;
    case VT_BSTR: {
      const bstrPtr = koffi.decode(buf, 8, 'void*');
      const s = bstrToJs(bstrPtr);
      return s;
    }
    case VT_DISPATCH: {
      const dispPtr = koffi.decode(buf, 8, 'void*');
      if (!dispPtr) return null;
      return wrapDispatch(dispPtr, fromPropGet);
    }
    default:
      return undefined;
  }
}

function getDispId(pDisp, name) {
  const getIDsOfNames = getVtableFn(pDisp, 5, ProtoGetIDsOfNames);
  const nameBuf = makeWidePtrBuffer(name);
  const namePtrArr = [nameBuf];
  const dispIdOut = [0];
  const hr = getIDsOfNames(pDisp, IID_NULL, namePtrArr, 1, LOCALE_USER_DEFAULT, dispIdOut);
  if (hr < 0) {
    const err = new Error(`Unknown name: ${name} (HRESULT 0x${(hr >>> 0).toString(16)})`);
    err.hresult = hr;
    throw err;
  }
  return dispIdOut[0];
}

function invokeDisp(pDisp, dispId, flags, args = [], fromPropGet = false) {
  const invoke = getVtableFn(pDisp, 6, ProtoInvoke);
  const cArgs = args.length;
  const rgvarg = cArgs > 0 ? Buffer.alloc(cArgs * VARIANT_SIZE) : null;
  const allocatedBstrs = [];

  try {
    // DISPPARAMS arguments are in reverse order
    for (let i = 0; i < cArgs; i++) {
      const bstr = encodeVariant(rgvarg, (cArgs - 1 - i) * VARIANT_SIZE, args[i]);
      if (bstr) allocatedBstrs.push(bstr);
    }

    const dispParams = Buffer.alloc(DISPPARAMS_SIZE);
    if (rgvarg) {
      koffi.encode(dispParams, 0, 'void*', rgvarg);
    }

    let namedArgBuf = null;
    if (flags & DISPATCH_PROPERTYPUT) {
      namedArgBuf = Buffer.alloc(4);
      namedArgBuf.writeInt32LE(DISPID_PROPERTYPUT, 0);
      koffi.encode(dispParams, 8, 'void*', namedArgBuf);
      dispParams.writeUInt32LE(cArgs, 16);
      dispParams.writeUInt32LE(1, 20);
    } else {
      dispParams.writeUInt32LE(cArgs, 16);
      dispParams.writeUInt32LE(0, 20);
    }

    const varResult = Buffer.alloc(VARIANT_SIZE);
    VariantInit(varResult);
    const excepInfo = Buffer.alloc(EXCEPINFO_SIZE);
    const argErr = [0];

    const hr = invoke(
      pDisp,
      dispId,
      IID_NULL,
      LOCALE_USER_DEFAULT,
      flags,
      dispParams,
      flags & DISPATCH_PROPERTYPUT ? null : varResult,
      excepInfo,
      argErr
    );

    if (hr < 0) {
      let msg = `COM Invoke failed (HRESULT 0x${(hr >>> 0).toString(16)})`;
      const bstrDesc = koffi.decode(excepInfo, 16, 'void*');
      if (bstrDesc) {
        const desc = bstrToJs(bstrDesc);
        if (desc) msg = `${desc} (0x${(hr >>> 0).toString(16)})`;
        SysFreeString(bstrDesc);
      }
      const bstrSrc = koffi.decode(excepInfo, 8, 'void*');
      if (bstrSrc) SysFreeString(bstrSrc);
      const bstrHelp = koffi.decode(excepInfo, 24, 'void*');
      if (bstrHelp) SysFreeString(bstrHelp);
      const err = new Error(msg);
      err.hresult = hr;
      throw err;
    }

    if (flags & DISPATCH_PROPERTYPUT) {
      return undefined;
    }

    const vt = varResult.readUInt16LE(0);
    const result = decodeVariant(varResult, fromPropGet);
    // Do not VariantClear VT_DISPATCH if we wrapped it (the wrapper owns it, or we AddRef'd)
    if (vt !== VT_DISPATCH) {
      VariantClear(varResult);
    }
    return result;
  } finally {
    for (const b of allocatedBstrs) {
      SysFreeString(b);
    }
  }
}

const registry = typeof FinalizationRegistry !== 'undefined'
  ? new FinalizationRegistry((pDisp) => {
      try {
        const release = getVtableFn(pDisp, 2, ProtoRelease);
        release(pDisp);
      } catch {
        // ignore
      }
    })
  : null;

function wrapDispatch(pDisp, fromPropGet = false) {
  const target = function (...args) {
    // Allow calling default method/collection indexer e.g. app.Children(0)
    return invokeDisp(pDisp, 0, DISPATCH_METHOD | DISPATCH_PROPERTYGET, args);
  };
  target.__comPtr = pDisp;
  if (registry) registry.register(target, pDisp);

  const proxy = new Proxy(target, {
    get(_t, prop) {
      if (prop === '__comPtr') return pDisp;
      if (prop === 'then' || prop === Symbol.toPrimitive || prop === Symbol.toStringTag) {
        return undefined;
      }
      if (typeof prop === 'symbol') return undefined;
      if (prop === 'toJSON') return () => '[COMObject]';

      const dispId = getDispId(pDisp, String(prop));
      // Try propertyget first; pass fromPropGet=true so any returned COM object
      // is wrapped ONCE with fromPropGet=true (no duplicate FinalizationRegistry release).
      try {
        return invokeDisp(pDisp, dispId, DISPATCH_PROPERTYGET, [], true);
      } catch {
        // Return a callable function for methods like findById(...), sendVKey(...)
        return (...args) => invokeDisp(pDisp, dispId, DISPATCH_METHOD | DISPATCH_PROPERTYGET, args, false);
      }
    },
    set(_t, prop, value) {
      const dispId = getDispId(pDisp, String(prop));
      invokeDisp(pDisp, dispId, DISPATCH_PROPERTYPUT, [value]);
      return true;
    },
    apply(_t, _thisArg, args) {
      try {
        return invokeDisp(pDisp, 0, DISPATCH_METHOD | DISPATCH_PROPERTYGET, args);
      } catch (err) {
        // Handle 0-arg COM methods (e.g. tree.GetAllNodeKeys(), tree.GetColumnNames(), GetScriptingEngine())
        // where DISPATCH_PROPERTYGET already returned the target object.
        if (fromPropGet && args.length === 0) {
          return proxy;
        }
        throw err;
      }
    },
  });

  return proxy;
}

/**
 * winax-compatible COM Object factory:
 * - Tries ROT/Moniker GetObject (CoGetObject) first for monikers like "SAPGUI"
 * - Falls back to CoCreateInstance via CLSIDFromProgID for ProgIDs like "WScript.Shell"
 */
function ComObject(progIdOrMoniker) {
  const out = [null];
  // First try CoCreateInstance if it's a ProgID
  const clsid = Buffer.alloc(16);
  const hrProg = CLSIDFromProgID(progIdOrMoniker, clsid);
  if (hrProg >= 0) {
    const hrCreate = CoCreateInstance(clsid, null, CLSCTX_ALL, IID_IDispatch, out);
    if (hrCreate >= 0 && out[0]) {
      return wrapDispatch(out[0]);
    }
  }

  // Otherwise try CoGetObject (e.g. "SAPGUI" ROT moniker)
  const hrGet = CoGetObject(progIdOrMoniker, null, IID_IDispatch, out);
  if (hrGet >= 0 && out[0]) {
    return wrapDispatch(out[0]);
  }

  throw new Error(
    `Could not create or attach to COM object "${progIdOrMoniker}" (HRESULT 0x${(hrGet >>> 0).toString(16)})`
  );
}

module.exports = {
  Object: ComObject,
  koffi,
};
