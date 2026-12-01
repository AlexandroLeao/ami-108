"""Loopback-only OTLP capture for the synthetic AMI-02 smoke."""
import json
import sys
from http.server import BaseHTTPRequestHandler, HTTPServer

from google.protobuf.json_format import MessageToDict
from google.protobuf.message import DecodeError
from opentelemetry.proto.collector.trace.v1.trace_service_pb2 import (
    ExportTraceServiceRequest,
    ExportTraceServiceResponse,
)


class Receiver(BaseHTTPRequestHandler):
    def read_payload(self):
        limit = 1024 * 1024
        if self.headers.get("Transfer-Encoding") == "chunked":
            data = bytearray()
            while True:
                length = int(self.rfile.readline(64).strip(), 16)
                if not 0 <= length <= limit - len(data):
                    raise ValueError("Invalid chunk size")
                if length == 0:
                    if self.rfile.readline(64) != b"\r\n":
                        raise ValueError("Unexpected trailers")
                    return bytes(data)
                data.extend(self.rfile.read(length))
                if self.rfile.read(2) != b"\r\n":
                    raise ValueError("Invalid chunk delimiter")
        length = int(self.headers.get("Content-Length", "0"))
        if not 0 < length <= limit:
            raise ValueError("Invalid body size")
        return self.rfile.read(length)

    def do_POST(self):
        if self.path != "/v1/traces":
            self.send_error(404)
            return
        self.connection.settimeout(2)
        try:
            message = ExportTraceServiceRequest.FromString(self.read_payload())
        except (ValueError, DecodeError, TimeoutError):
            self.send_error(400)
            return
        print(json.dumps(MessageToDict(message)), flush=True)
        self.send_response(200)
        self.send_header("Content-Type", "application/x-protobuf")
        self.end_headers()
        self.wfile.write(ExportTraceServiceResponse().SerializeToString())

    def log_message(self, *_args):
        pass


if __name__ == "__main__":
    HTTPServer(("127.0.0.1", int(sys.argv[1])), Receiver).serve_forever()
