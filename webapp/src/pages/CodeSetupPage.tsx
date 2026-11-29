import React, { useState } from 'react';
import { useParams } from 'react-router-dom';
import { Container, Row, Col, Card, CardBody, CardHeader, Nav, NavItem, NavLink, TabContent, TabPane } from 'reactstrap';
import { API_BASE_URL, listApiKeys } from '../api';
import { useQuery } from '@tanstack/react-query';
import ApiKey from '../common/types/ApiKey.js';
import HowToSetYourEnv from '../components/HowToSetYourEnv';

const CodeSetupPage: React.FC = () => {
  const { organisationId } = useParams<{ organisationId: string }>();
  const [activeTab, setActiveTab] = useState('python');

  const {data:apiKeys, isLoading, error} = useQuery({
    queryKey: ['apiKeys', organisationId],
    queryFn: () => listApiKeys(organisationId!),
    enabled: !!organisationId,
  });
  const apiKey = apiKeys?.[0];
  return (
    <Container>
      <Row>
        <Col>
          <h1>Code Setup</h1>
          <p className="text-muted">Setup instructions for organisation: {organisationId}</p>
        </Col>
      </Row>

      <Row className="mt-4">
        <Col>
          <Card>
            <CardHeader>
              <Nav tabs>
                <NavItem>
                  <NavLink
                    className={activeTab === 'python' ? 'active' : ''}
                    onClick={() => setActiveTab('python')}
                    style={{ cursor: 'pointer' }}
                  >
                    Python
                  </NavLink>
                </NavItem>
                <NavItem>
                  <NavLink
                    className={activeTab === 'javascript' ? 'active' : ''}
                    onClick={() => setActiveTab('javascript')}
                    style={{ cursor: 'pointer' }}
                  >
                    JavaScript
                  </NavLink>
                </NavItem>
				<NavItem>
                  <NavLink
                    className={activeTab === 'golang' ? 'active' : ''}
                    onClick={() => setActiveTab('golang')}
                    style={{ cursor: 'pointer' }}
                  >
                    Golang
                  </NavLink>
                </NavItem>
				<NavItem>
                  <NavLink
                    className={activeTab === 'api' ? 'active' : ''}
                    onClick={() => setActiveTab('api')}
                    style={{ cursor: 'pointer' }}
                  >
                    API
                  </NavLink>
                </NavItem>
				<NavItem>
                  <NavLink
                    className={activeTab === 'opentelemetry' ? 'active' : ''}
                    onClick={() => setActiveTab('opentelemetry')}
                    style={{ cursor: 'pointer' }}
                  >
                    OpenTelemetry
                  </NavLink>
                </NavItem>
              </Nav>
            </CardHeader>
            <CardBody>
              <TabContent activeTab={activeTab}>
                <TabPane tabId="python">
                  <PythonCodeSetupPane apiKey={apiKey} />
                </TabPane>
                <TabPane tabId="javascript">
				<JavaScriptCodeSetupPane apiKey={apiKey} />
                </TabPane>
				<TabPane tabId="golang">
				<GolangCodeSetupPane apiKey={apiKey} />
				</TabPane>
				<TabPane tabId="api">
				<APICodeSetupPane apiKey={apiKey} />
				</TabPane>
				<TabPane tabId="opentelemetry">
				<OpenTelemetryCodeSetupPane />
				</TabPane>
              </TabContent>
            </CardBody>
          </Card>
        </Col>
      </Row>
    </Container>
  );
};

function PythonCodeSetupPane({ apiKey }: { apiKey?: ApiKey }) {
  return (
    <div>
      <h5>Install the Python client</h5>
      <pre>
pip install aiqa-client
      </pre>
	  <HowToSetYourEnv />
      <h5>Trace your functions</h5>
      <p>
        Use the <code>@WithTracing</code> or <code>@WithTracingAsync</code> decorators from the client. For example:
      </p>
      <pre><code>{`from aiqa import WithTracing

@WithTracing
def my_function(x):
    return x * 2

result = my_function(5)
      `}</code></pre>
      <SendFeedbackHelp code={`from aiqa import submit_feedback, get_active_trace_id, get_span_id

# While handling the request (e.g. in the traced root function), keep the IDs
trace_id = get_active_trace_id()
root_span_id = get_span_id()

# Later, when the user clicks thumbs-up / thumbs-down
await submit_feedback(trace_id, thumbs_up=False, comment="Wrong answer", root_span_id=root_span_id)`} />

<h5>That's it!</h5>
<p>For setting extra attributes and other features - please see <code>tracing.py</code> in the client-python library.</p>
    </div>
  );
}

function JavaScriptCodeSetupPane({ apiKey }: { apiKey?: ApiKey }) {
  return (
    <div>
 <h5>Install the client-js library</h5>
<p><code>npm install aiqa-client</code></p>
<HowToSetYourEnv />
<h5>Wrap the functions you want to trace using the <code>withTracing</code> or <code>withTracingAsync</code> decorators</h5>
<pre><code>{`import { withTracing, withTracingAsync } from 'aiqa-client';

const tracedFn = withTracing(fn);

// Just use the tracedFn as normal instead of the original fn
tracedFn(5);`}</code></pre>
<SendFeedbackHelp code={`import { submitFeedback, getTraceId, getSpanId } from 'aiqa-client';

// While handling the request (e.g. in the traced root function), keep the IDs
const traceId = getTraceId();
const rootSpanId = getSpanId();

// Later, when the user clicks thumbs-up / thumbs-down
await submitFeedback(traceId, { thumbsUp: false, comment: 'Wrong answer', rootSpanId });`} />
<h5>That's it!</h5>
<p>For setting extra attributes and other features - please see <code>tracing.ts</code> in the client-js library.</p>
    </div>
  );
}
function GolangCodeSetupPane({ apiKey }: { apiKey?: ApiKey }) {
  return (
    <div>
      <h5>Install the client-go library</h5>
      <p><code>go get github.com/winterwell/aiqa-client-go</code></p>
      <HowToSetYourEnv />
      <h5>Initialize tracing and wrap functions with <code>WithTracing</code></h5>
      <pre><code>{`import (
    "context"
    "time"
    "github.com/winterwell/aiqa-client-go"
)

func main() {
    // Initialize tracing
    err := aiqa.InitTracing("", "")
    if err != nil {
        panic(err)
    }
    defer func() {
        ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
        defer cancel()
        aiqa.ShutdownTracing(ctx)
    }()

    // Wrap a function with tracing
    multiply := func(x, y int) int {
        return x * y
    }
    tracedMultiply := aiqa.WithTracing(multiply).(func(int, int) int)
    
    result := tracedMultiply(5, 3)
}`}</code></pre>
      <h5>That's it!</h5>
      <p>For setting extra attributes and other features - please see <code>tracing.go</code> in the client-go library.</p>
    </div>
  );
}

function APICodeSetupPane({ apiKey }: { apiKey?: ApiKey }) {
  return (
    <div>
      <h5>API Integration Instructions</h5>
	  <p>We recommend using a client library if possible.</p>
      <p>
        To add a span via the API, you can use <code>curl</code> to send a POST request to your AIQA server.
        <br/>
        Here is an example:
      </p>
      <pre>
<code>{`curl -X POST \\
  -H "Content-Type: application/json" \\
  -H "X-API-Key: YOUR_API_KEY" \\
  http://localhost:4318/span \\
  -d '{
    "organisation": "YOUR_ORGANISATION_ID",
    "traceId": "example-trace-id",
    "name": "operationName",
    "startTime": 1719260281123,
    "endTime": 1719260283123,
    "attributes": {
      "input": {"custom.key": "value"},
      "output": {"custom.key": "value"}
    }
  }'
`}</code>
      </pre>
      <ul>
        <li><strong>organisation</strong>: Your organisation ID (see your environment variables).</li>
        <li><strong>traceId</strong>: Use the same traceId to connect related spans.</li>
        <li><strong>name</strong>: Name of the operation or function.</li>
        <li><strong>startTime/endTime</strong>: Milliseconds since epoch (UTC). Use <code>Date.now()</code> or similar.</li>
        <li><strong>attributes</strong>: (Optional) Custom attributes as key-value pairs.</li>
      </ul>
      <p>
        The <code>X-API-Key</code> header must be set to your API key.<br/>
        You can find your API key and organisation ID in your <code>.env</code> file.
      </p>
    </div>
  );
}

function OpenTelemetryCodeSetupPane({}: { }) {
  const endpointUrl = `${API_BASE_URL}/v1/traces`;
  
  return (
    <div>
      <p>
        Configure your OpenTelemetry SDK to export traces to AIQA using the OTLP (OpenTelemetry Protocol) exporter.
      </p>
      
      <h5>Endpoint Configuration with your AIQA API Key</h5>
      <p>Set the following environment variables to configure the OTLP endpoint and headers:</p>
      <pre><code>{`OTEL_EXPORTER_OTLP_ENDPOINT=${endpointUrl}`}</code></pre>
      <pre><code>{`OTEL_EXPORTER_OTLP_HEADERS=Authorization=Bearer YOUR_API_KEY`}</code></pre>
      
      <h5>Example Attributes</h5>
      <p>
        Here are some example attributes you can set on your spans following the GenAI semantic conventions:
      </p>
      <pre><code>{`// GenAI request attributes
gen_ai.request.model = "gpt-4"
gen_ai.request.prompt = "What is the capital of France?"
gen_ai.request.max_tokens = 100
gen_ai.request.temperature = 0.7

// GenAI response attributes
gen_ai.response.model = "gpt-4"
gen_ai.response.finish_reason = "stop"
gen_ai.response.id = "chatcmpl-123"
gen_ai.usage.input_tokens = 10
gen_ai.usage.output_tokens = 20`}</code></pre>

      <SendFeedbackHelp code={`// A span named "feedback", in the same trace, as a child of the root span
gen_ai.evaluation.name = "user_feedback"
gen_ai.evaluation.score.value = -1     // 1 = thumbs-up, -1 = thumbs-down
gen_ai.evaluation.score.label = "negative"
gen_ai.evaluation.explanation = "Wrong answer"  // optional comment`} />
      
      <h5>More Information</h5>
      <p>
        For a complete list of GenAI semantic convention attributes, see:{' '}
        <a href="https://opentelemetry.io/docs/specs/semconv/genai/" target="_blank" rel="noopener noreferrer">
          OpenTelemetry GenAI Semantic Conventions
        </a>
      </p>
    </div>
  );
}

/** Shared "Send feedback" section. Feedback spans use the OTel gen_ai.evaluation.* attributes - see specs/feedback/spec.md */
function SendFeedbackHelp({ code }: { code: string }) {
  return (
    <>
      <h5>Send user feedback</h5>
      <p>
        Record thumbs-up / thumbs-down and comments against a trace, even after it has finished.
        Feedback is sent as a <code>feedback</code> span in the same trace, using the OpenTelemetry <code>gen_ai.evaluation.*</code> attributes.
        Pass the root span ID if you have it; otherwise AIQA finds the root span.
        You can then filter and sort traces by feedback, and turn them into Dataset Examples.
      </p>
      <pre><code>{code}</code></pre>
    </>
  );
}

export default CodeSetupPage;

