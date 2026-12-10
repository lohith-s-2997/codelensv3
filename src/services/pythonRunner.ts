import { EngineStatus, PythonExecutionResult } from '../types';

type StatusListener = (status: EngineStatus, message?: string) => void;

class PythonRunner {
  private worker: Worker | null = null;
  private status: EngineStatus = 'loading';
  private statusMessage: string = 'PYTHON ENGINE LOADING';
  private listeners: Set<StatusListener> = new Set();
  private pendingRuns: Map<
    string,
    {
      resolve: (result: PythonExecutionResult) => void;
      reject: (err: Error) => void;
    }
  > = new Map();
  private workerSupported: boolean = true;
  private fallbackPyodide: any = null;
  private fallbackInitializing: boolean = false;

  constructor() {
    this.initWorker();
  }

  public subscribeStatus(listener: StatusListener): () => void {
    this.listeners.add(listener);
    listener(this.status, this.statusMessage);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private setStatus(status: EngineStatus, message?: string) {
    this.status = status;
    if (message) this.statusMessage = message;
    this.listeners.forEach((fn) => fn(this.status, this.statusMessage));
  }

  public getStatus(): EngineStatus {
    return this.status;
  }

  public getStatusMessage(): string {
    return this.statusMessage;
  }

  private initWorker() {
    if (typeof window === 'undefined') return;

    try {
      this.setStatus('loading', 'INITIALIZING PYTHON ENGINE...');

      // Attempt to instantiate the isolated Pyodide Web Worker
      this.worker = new Worker('/workers/pythonWorker.js');

      this.worker.onmessage = (event: MessageEvent) => {
        const { type, status, message, id, stdout, stderr, error, events, executionTimeMs } = event.data;

        if (type === 'STATUS') {
          if (status === 'ready') {
            this.setStatus('ready', 'ENGINE READY');
          } else if (status === 'loading') {
            this.setStatus('loading', message || 'PYTHON ENGINE LOADING');
          } else if (status === 'error') {
            this.setStatus('error', message || 'ENGINE ERROR');
            // If worker loading failed, attempt fallback to main thread
            this.initFallback();
          }
        } else if (type === 'RUN_START') {
          this.setStatus('running', 'EXECUTING...');
        } else if (type === 'RUN_RESULT') {
          const pending = this.pendingRuns.get(id);
          if (pending) {
            this.pendingRuns.delete(id);
            if (error) {
              this.setStatus('error', 'EXECUTION ERROR');
            } else {
              this.setStatus('success', `SUCCESS (${executionTimeMs}ms)`);
            }
            pending.resolve({
              stdout: stdout || '',
              stderr: stderr || '',
              error: error || null,
              events: events || [],
              executionTimeMs: executionTimeMs || 1,
            });
          }
        }
      };

      this.worker.onerror = (err) => {
        console.warn('[PythonRunner] Web Worker error encountered. Falling back to in-thread Pyodide...', err);
        this.workerSupported = false;
        if (this.worker) {
          this.worker.terminate();
          this.worker = null;
        }
        this.initFallback();
      };

      // Ping worker to initialize
      this.worker.postMessage({ type: 'INIT' });
    } catch (err) {
      console.warn('[PythonRunner] Web Worker failed to instantiate. Using fallback:', err);
      this.workerSupported = false;
      this.initFallback();
    }
  }

  /**
   * Fallback in case Web Worker is disallowed by browser/iframe environment.
   */
  private async initFallback() {
    if (this.fallbackPyodide || this.fallbackInitializing) return;
    this.fallbackInitializing = true;
    this.setStatus('loading', 'PYTHON ENGINE LOADING (IN-THREAD)...');

    try {
      if (!(window as any).loadPyodide) {
        await new Promise<void>((resolve, reject) => {
          const script = document.createElement('script');
          script.src = 'https://cdn.jsdelivr.net/pyodide/v0.26.4/full/pyodide.js';
          script.onload = () => resolve();
          script.onerror = (e) => reject(new Error('Failed to load Pyodide script'));
          document.head.appendChild(script);
        });
      }

      this.fallbackPyodide = await (window as any).loadPyodide({
        indexURL: 'https://cdn.jsdelivr.net/pyodide/v0.26.4/full/',
      });

      await this.fallbackPyodide.runPythonAsync(`
import sys
import io
import json
import traceback
import ast

class CodeLensTransformer(ast.NodeTransformer):
    def __init__(self, source_lines=None):
        super().__init__()
        self._ast_counter = 0
        self._source_lines = source_lines or []
        self._loop_depth_stack = []

    def _next_ast_id(self):
        self._ast_counter += 1
        return f"ast_expr:{self._ast_counter}"

    def _safe_unparse(self, node):
        try:
            return ast.unparse(node)
        except Exception:
            return None

    def _make_empty_lambda(self, body_node):
        return ast.Lambda(
            args=ast.arguments(
                posonlyargs=[],
                args=[],
                kwonlyargs=[],
                kw_defaults=[],
                defaults=[]
            ),
            body=body_node
        )

    def _collect_stmt_lines(self, stmt):
        lines = []
        for n in ast.walk(stmt):
            ln = getattr(n, 'lineno', None)
            if ln is not None:
                lines.append(ln)
        return sorted(set(lines))

    def _get_current_skipped_lines(self, current_line):
        if not self._loop_depth_stack:
            return []
        top_loop = self._loop_depth_stack[-1]
        if top_loop is None:
            return []
        lines = set()
        for frame_lines in top_loop['following_lines_frames']:
            for ln in frame_lines:
                if ln > current_line:
                    lines.add(ln)
        return sorted(lines)

    def _visit_stmt_list(self, stmts):
        out = []
        top_loop = self._loop_depth_stack[-1] if self._loop_depth_stack else None
        for idx, s in enumerate(stmts):
            if top_loop is not None:
                following = []
                for rem in stmts[idx + 1:]:
                    following.extend(self._collect_stmt_lines(rem))
                top_loop['following_lines_frames'].append(following)
            res = self.visit(s)
            if top_loop is not None:
                top_loop['following_lines_frames'].pop()
            if res is None:
                continue
            if isinstance(res, list):
                out.extend(res)
            else:
                out.append(res)
        if not out:
            out.append(ast.Pass())
        return out

    def _is_elif_node(self, if_node):
        lineno = getattr(if_node, 'lineno', None)
        if lineno is not None and 1 <= lineno <= len(self._source_lines):
            stripped = self._source_lines[lineno - 1].lstrip()
            return stripped.startswith('elif ') or stripped.startswith('elif(') or stripped.startswith('elif\\t')
        return False

    def _find_else_lineno(self, first_orelse_stmt, prev_last_line):
        start_line = getattr(first_orelse_stmt, 'lineno', prev_last_line)
        for ln in range(start_line, max(0, prev_last_line - 1), -1):
            if 1 <= ln <= len(self._source_lines):
                stripped = self._source_lines[ln - 1].lstrip()
                if stripped.startswith('else:') or stripped.startswith('else '):
                    return ln
        return start_line

    def visit_Module(self, node):
        node.body = self._visit_stmt_list(node.body)
        return node

    def visit_Assign(self, node):
        if len(node.targets) == 1 and isinstance(node.targets[0], ast.Name):
            target_name = node.targets[0].id
            line = node.lineno

            source_var = None
            is_literal = False

            if isinstance(node.value, ast.Name):
                source_var = node.value.id
            elif isinstance(node.value, ast.Constant):
                is_literal = True
            elif (
                isinstance(node.value, ast.UnaryOp)
                and isinstance(node.value.op, (ast.UAdd, ast.USub))
                and isinstance(node.value.operand, ast.Constant)
            ):
                is_literal = True

            transformed_value = self.visit(node.value)
            source_ast_id = getattr(transformed_value, '_codelens_ast_id', None)

            call = ast.Call(
                func=ast.Name(id='__codelens_record_assign', ctx=ast.Load()),
                args=[
                    ast.Constant(value=target_name),
                    transformed_value,
                    ast.Constant(value=source_var),
                    ast.Constant(value=is_literal),
                    ast.Constant(value=source_ast_id),
                    ast.Constant(value=line)
                ],
                keywords=[]
            )
            node.value = call
            return node
        self.generic_visit(node)
        return node

    def visit_AugAssign(self, node):
        if isinstance(node.target, ast.Name):
            op_map = {
                ast.Add: '+',
                ast.Sub: '-',
                ast.Mult: '*',
                ast.Div: '/',
            }
            op_str = op_map.get(type(node.op))
            if op_str is not None:
                target_name = node.target.id
                rhs_name = node.value.id if isinstance(node.value, ast.Name) else None
                transformed_rhs = self.visit(node.value)
                rhs_ast_id = getattr(transformed_rhs, '_codelens_ast_id', None)
                line = node.lineno
                call = ast.Call(
                    func=ast.Name(id='__codelens_record_augassign', ctx=ast.Load()),
                    args=[
                        ast.Constant(value=target_name),
                        ast.Constant(value=op_str),
                        ast.Name(id=target_name, ctx=ast.Load()),
                        transformed_rhs,
                        ast.Constant(value=rhs_name),
                        ast.Constant(value=rhs_ast_id),
                        ast.Constant(value=line)
                    ],
                    keywords=[]
                )
                return ast.Assign(
                    targets=[ast.Name(id=target_name, ctx=ast.Store())],
                    value=call
                )
        self.generic_visit(node)
        return node

    def visit_BinOp(self, node):
        left_name = node.left.id if isinstance(node.left, ast.Name) else None
        right_name = node.right.id if isinstance(node.right, ast.Name) else None

        left = self.visit(node.left)
        right = self.visit(node.right)

        left_ast_id = getattr(left, '_codelens_ast_id', None)
        right_ast_id = getattr(right, '_codelens_ast_id', None)

        op_fn = None
        if isinstance(node.op, ast.Add):
            op_fn = '__codelens_record_add'
        elif isinstance(node.op, ast.Sub):
            op_fn = '__codelens_record_sub'
        elif isinstance(node.op, ast.Mult):
            op_fn = '__codelens_record_mult'
        elif isinstance(node.op, ast.Div):
            op_fn = '__codelens_record_div'

        if op_fn is not None:
            ast_id = self._next_ast_id()
            line = node.lineno
            call = ast.Call(
                func=ast.Name(id=op_fn, ctx=ast.Load()),
                args=[
                    left,
                    right,
                    ast.Constant(value=left_name),
                    ast.Constant(value=right_name),
                    ast.Constant(value=left_ast_id),
                    ast.Constant(value=right_ast_id),
                    ast.Constant(value=ast_id),
                    ast.Constant(value=line)
                ],
                keywords=[]
            )
            call._codelens_ast_id = ast_id
            return call

        node.left = left
        node.right = right
        return node

    def visit_Compare(self, node):
        op_map = {
            ast.Eq: '==',
            ast.NotEq: '!=',
            ast.Gt: '>',
            ast.Lt: '<',
            ast.GtE: '>=',
            ast.LtE: '<=',
        }
        ops_str = []
        for op in node.ops:
            mapped = op_map.get(type(op))
            if mapped is None:
                self.generic_visit(node)
                return node
            ops_str.append(mapped)

        if len(ops_str) == 1:
            left_node = node.left
            right_node = node.comparators[0]
            left_name = left_node.id if isinstance(left_node, ast.Name) else None
            right_name = right_node.id if isinstance(right_node, ast.Name) else None

            left = self.visit(left_node)
            right = self.visit(right_node)
            left_ast_id = getattr(left, '_codelens_ast_id', None)
            right_ast_id = getattr(right, '_codelens_ast_id', None)

            ast_id = self._next_ast_id()
            call = ast.Call(
                func=ast.Name(id='__codelens_record_compare', ctx=ast.Load()),
                args=[
                    ast.Constant(value=ops_str[0]),
                    left,
                    right,
                    ast.Constant(value=left_name),
                    ast.Constant(value=right_name),
                    ast.Constant(value=left_ast_id),
                    ast.Constant(value=right_ast_id),
                    ast.Constant(value=ast_id),
                    ast.Constant(value=node.lineno)
                ],
                keywords=[]
            )
            call._codelens_ast_id = ast_id
            return call

        # Chained comparison (e.g. 1 < x < 10) evaluated lazily left-to-right
        terms = [node.left] + list(node.comparators)
        term_tuples = []
        for term in terms:
            t_name = term.id if isinstance(term, ast.Name) else None
            t_expr = None if (isinstance(term, ast.Name) or isinstance(term, ast.Constant)) else self._safe_unparse(term)
            visited_term = self.visit(term)
            t_ast_id = getattr(visited_term, '_codelens_ast_id', None)
            thunk = self._make_empty_lambda(visited_term)
            term_tuples.append(ast.Tuple(
                elts=[
                    thunk,
                    ast.Constant(value=t_name),
                    ast.Constant(value=t_expr),
                    ast.Constant(value=t_ast_id)
                ],
                ctx=ast.Load()
            ))

        ast_id = self._next_ast_id()
        call = ast.Call(
            func=ast.Name(id='__codelens_record_chained_compare', ctx=ast.Load()),
            args=[
                ast.List(elts=[ast.Constant(value=s) for s in ops_str], ctx=ast.Load()),
                ast.List(elts=term_tuples, ctx=ast.Load()),
                ast.Constant(value=ast_id),
                ast.Constant(value=node.lineno)
            ],
            keywords=[]
        )
        call._codelens_ast_id = ast_id
        return call

    def visit_BoolOp(self, node):
        op_str = 'and' if isinstance(node.op, ast.And) else 'or' if isinstance(node.op, ast.Or) else None
        if op_str is None:
            self.generic_visit(node)
            return node

        arg_tuples = []
        for val_node in node.values:
            v_name = val_node.id if isinstance(val_node, ast.Name) else None
            v_expr = None if (isinstance(val_node, ast.Name) or isinstance(val_node, ast.Constant)) else self._safe_unparse(val_node)
            visited_val = self.visit(val_node)
            v_ast_id = getattr(visited_val, '_codelens_ast_id', None)
            thunk = self._make_empty_lambda(visited_val)
            arg_tuples.append(ast.Tuple(
                elts=[
                    thunk,
                    ast.Constant(value=v_name),
                    ast.Constant(value=v_expr),
                    ast.Constant(value=v_ast_id)
                ],
                ctx=ast.Load()
            ))

        ast_id = self._next_ast_id()
        call = ast.Call(
            func=ast.Name(id='__codelens_record_boolop', ctx=ast.Load()),
            args=[
                ast.Constant(value=op_str),
                ast.List(elts=arg_tuples, ctx=ast.Load()),
                ast.Constant(value=ast_id),
                ast.Constant(value=node.lineno)
            ],
            keywords=[]
        )
        call._codelens_ast_id = ast_id
        return call

    def visit_UnaryOp(self, node):
        if isinstance(node.op, ast.Not):
            op_node = node.operand
            op_name = op_node.id if isinstance(op_node, ast.Name) else None
            op_expr = None if (isinstance(op_node, ast.Name) or isinstance(op_node, ast.Constant)) else self._safe_unparse(op_node)
            visited_operand = self.visit(op_node)
            op_ast_id = getattr(visited_operand, '_codelens_ast_id', None)

            ast_id = self._next_ast_id()
            call = ast.Call(
                func=ast.Name(id='__codelens_record_not', ctx=ast.Load()),
                args=[
                    visited_operand,
                    ast.Constant(value=op_name),
                    ast.Constant(value=op_expr),
                    ast.Constant(value=op_ast_id),
                    ast.Constant(value=ast_id),
                    ast.Constant(value=node.lineno)
                ],
                keywords=[]
            )
            call._codelens_ast_id = ast_id
            return call

        self.generic_visit(node)
        return node

    def visit_If(self, node):
        # Flatten if / elif / else chain while preserving nested if inside else
        branches = []
        cur = node
        is_first = True
        while cur is not None:
            kind = 'if' if is_first else 'elif'
            cond_text = self._safe_unparse(cur.test) or 'condition'
            last_body_line = getattr(cur.body[-1], 'end_lineno', None) or getattr(cur.body[-1], 'lineno', cur.lineno)
            branches.append({
                'kind': kind,
                'test': cur.test,
                'cond_text': cond_text,
                'line': cur.lineno,
                'end_line': last_body_line,
                'body': cur.body,
            })
            is_first = False

            if cur.orelse:
                if len(cur.orelse) == 1 and isinstance(cur.orelse[0], ast.If) and self._is_elif_node(cur.orelse[0]):
                    cur = cur.orelse[0]
                else:
                    else_line = self._find_else_lineno(cur.orelse[0], last_body_line)
                    last_else_line = getattr(cur.orelse[-1], 'end_lineno', None) or getattr(cur.orelse[-1], 'lineno', else_line)
                    branches.append({
                        'kind': 'else',
                        'test': None,
                        'cond_text': 'else',
                        'line': else_line,
                        'end_line': last_else_line,
                        'body': cur.orelse,
                    })
                    cur = None
            else:
                cur = None

        branch_specs_ast = ast.List(
            elts=[
                ast.Dict(
                    keys=[
                        ast.Constant(value='kind'),
                        ast.Constant(value='conditionText'),
                        ast.Constant(value='line'),
                        ast.Constant(value='watchedVars'),
                    ],
                    values=[
                        ast.Constant(value=b['kind']),
                        ast.Constant(value=b['cond_text']),
                        ast.Constant(value=b['line']),
                        ast.List(
                            elts=[
                                ast.Constant(value=v)
                                for v in (self._collect_load_names(b['test']) if b['test'] is not None else [])
                            ],
                            ctx=ast.Load()
                        ),
                    ]
                )
                for b in branches
            ],
            ctx=ast.Load()
        )

        # Transform branch tests & bodies
        transformed_branches = []
        for idx, b in enumerate(branches):
            transformed_test = None
            test_ast_id = None
            if b['test'] is not None:
                transformed_test = self.visit(b['test'])
                test_ast_id = getattr(transformed_test, '_codelens_ast_id', None)
            transformed_body = self._visit_stmt_list(b['body'])
            transformed_branches.append((idx, b, transformed_test, test_ast_id, transformed_body))

        # Assemble ast.If chain bottom-up
        orelse_stmts = []
        for idx, b, t_test, test_ast_id, t_body in reversed(transformed_branches):
            enter_stmt = ast.Expr(value=ast.Call(
                func=ast.Name(id='__codelens_enter_branch', ctx=ast.Load()),
                args=[ast.Constant(value=idx), ast.Constant(value=b['line'])],
                keywords=[]
            ))
            exit_stmt = ast.Expr(value=ast.Call(
                func=ast.Name(id='__codelens_exit_branch', ctx=ast.Load()),
                args=[ast.Constant(value=idx), ast.Constant(value=b['end_line'])],
                keywords=[]
            ))
            wrapped_body = [enter_stmt] + t_body + [exit_stmt]

            if b['kind'] == 'else':
                orelse_stmts = wrapped_body
            else:
                test_begin_call = ast.Call(
                    func=ast.Name(id='__codelens_cond_test_begin', ctx=ast.Load()),
                    args=[ast.Constant(value=idx)],
                    keywords=[]
                )
                eval_call = ast.Call(
                    func=ast.Name(id='__codelens_eval_cond', ctx=ast.Load()),
                    args=[
                        ast.Constant(value=idx),
                        t_test,
                        ast.Constant(value=test_ast_id),
                        ast.Constant(value=b['line'])
                    ],
                    keywords=[]
                )
                if_stmt = ast.If(
                    test=ast.BoolOp(op=ast.And(), values=[test_begin_call, eval_call]),
                    body=wrapped_body,
                    orelse=orelse_stmts
                )
                orelse_stmts = [if_stmt]

        begin_stmt = ast.Expr(value=ast.Call(
            func=ast.Name(id='__codelens_begin_cond', ctx=ast.Load()),
            args=[branch_specs_ast, ast.Constant(value=node.lineno)],
            keywords=[]
        ))
        end_line = getattr(node, 'end_lineno', None) or branches[-1]['end_line']
        try_stmt = ast.Try(
            body=orelse_stmts,
            handlers=[],
            orelse=[],
            finalbody=[
                ast.Expr(value=ast.Call(
                    func=ast.Name(id='__codelens_end_cond', ctx=ast.Load()),
                    args=[ast.Constant(value=end_line)],
                    keywords=[]
                ))
            ]
        )
        return [begin_stmt, try_stmt]

    def visit_FunctionDef(self, node):
        self._loop_depth_stack.append(None)
        self.generic_visit(node)
        self._loop_depth_stack.pop()
        return node

    def visit_AsyncFunctionDef(self, node):
        self._loop_depth_stack.append(None)
        self.generic_visit(node)
        self._loop_depth_stack.pop()
        return node

    def visit_ClassDef(self, node):
        self._loop_depth_stack.append(None)
        self.generic_visit(node)
        self._loop_depth_stack.pop()
        return node

    def visit_Break(self, node):
        top_loop = self._loop_depth_stack[-1] if self._loop_depth_stack else None
        if top_loop is None:
            return node
        line = node.lineno
        skipped_lines = self._get_current_skipped_lines(line)
        record_call = ast.Expr(value=ast.Call(
            func=ast.Name(id='__codelens_loop_break', ctx=ast.Load()),
            args=[
                ast.Name(id=top_loop['ctx_var'], ctx=ast.Load()),
                ast.Constant(value=line),
                ast.List(elts=[ast.Constant(value=ln) for ln in skipped_lines], ctx=ast.Load())
            ],
            keywords=[]
        ))
        return [record_call, node]

    def visit_Continue(self, node):
        top_loop = self._loop_depth_stack[-1] if self._loop_depth_stack else None
        if top_loop is None:
            return node
        line = node.lineno
        skipped_lines = self._get_current_skipped_lines(line)
        record_call = ast.Expr(value=ast.Call(
            func=ast.Name(id='__codelens_loop_continue', ctx=ast.Load()),
            args=[
                ast.Name(id=top_loop['ctx_var'], ctx=ast.Load()),
                ast.Constant(value=line),
                ast.List(elts=[ast.Constant(value=ln) for ln in skipped_lines], ctx=ast.Load())
            ],
            keywords=[]
        ))
        return [record_call, node]

    def visit_For(self, node):
        if not isinstance(node.target, ast.Name):
            self.generic_visit(node)
            return node

        target_name = node.target.id
        iter_expr_str = self._safe_unparse(node.iter) or 'range(...)'
        header_text = f"for {target_name} in {iter_expr_str}"
        ctx_var = f"__codelens_loop_ctx_{self._next_ast_id().replace(':', '_')}"
        transformed_iter = self.visit(node.iter)
        self._loop_depth_stack.append({'ctx_var': ctx_var, 'loop_kind': 'for', 'following_lines_frames': []})
        transformed_body = self._visit_stmt_list(node.body)
        self._loop_depth_stack.pop()
        transformed_orelse = self._visit_stmt_list(node.orelse) if node.orelse else []

        last_body_line = getattr(node.body[-1], 'end_lineno', None) or getattr(node.body[-1], 'lineno', node.lineno)
        end_line = getattr(node, 'end_lineno', None) or last_body_line

        assign_ctx = ast.Assign(
            targets=[ast.Name(id=ctx_var, ctx=ast.Store())],
            value=ast.Call(
                func=ast.Name(id='__codelens_begin_loop', ctx=ast.Load()),
                args=[
                    transformed_iter,
                    ast.Constant(value=target_name),
                    ast.Constant(value=header_text),
                    ast.Constant(value=node.lineno)
                ],
                keywords=[]
            )
        )

        iter_start_stmt = ast.Expr(value=ast.Call(
            func=ast.Name(id='__codelens_loop_iter_start', ctx=ast.Load()),
            args=[
                ast.Name(id=ctx_var, ctx=ast.Load()),
                ast.Name(id=target_name, ctx=ast.Load()),
                ast.Constant(value=node.lineno)
            ],
            keywords=[]
        ))

        iter_end_stmt = ast.Expr(value=ast.Call(
            func=ast.Name(id='__codelens_loop_iter_end', ctx=ast.Load()),
            args=[
                ast.Name(id=ctx_var, ctx=ast.Load()),
                ast.Constant(value=last_body_line)
            ],
            keywords=[]
        ))

        wrapped_body = [
            ast.Try(
                body=[iter_start_stmt] + transformed_body,
                handlers=[],
                orelse=[],
                finalbody=[iter_end_stmt]
            )
        ]

        for_stmt = ast.For(
            target=ast.Name(id=target_name, ctx=ast.Store()),
            iter=ast.Call(
                func=ast.Name(id='__codelens_iter_loop', ctx=ast.Load()),
                args=[ast.Name(id=ctx_var, ctx=ast.Load())],
                keywords=[]
            ),
            body=wrapped_body,
            orelse=transformed_orelse
        )

        end_loop_stmt = ast.Expr(value=ast.Call(
            func=ast.Name(id='__codelens_end_loop', ctx=ast.Load()),
            args=[
                ast.Name(id=ctx_var, ctx=ast.Load()),
                ast.Constant(value=end_line)
            ],
            keywords=[]
        ))

        try_stmt = ast.Try(
            body=[for_stmt],
            handlers=[],
            orelse=[],
            finalbody=[end_loop_stmt]
        )

        return [assign_ctx, try_stmt]

    def _collect_load_names(self, expr_node):
        names = []
        seen = set()
        def walk(n):
            if isinstance(n, ast.Name) and isinstance(n.ctx, ast.Load):
                if n.id not in seen:
                    seen.add(n.id)
                    names.append(n.id)
                return
            for child in ast.iter_child_nodes(n):
                walk(child)
        walk(expr_node)
        return names

    def visit_While(self, node):
        cond_text = self._safe_unparse(node.test) or 'condition'
        header_text = f"while {cond_text}"
        watched_vars = self._collect_load_names(node.test)
        ctx_var = f"__codelens_while_ctx_{self._next_ast_id().replace(':', '_')}"

        transformed_test = self.visit(node.test)
        test_ast_id = getattr(transformed_test, '_codelens_ast_id', None)
        self._loop_depth_stack.append({'ctx_var': ctx_var, 'loop_kind': 'while', 'following_lines_frames': []})
        transformed_body = self._visit_stmt_list(node.body)
        self._loop_depth_stack.pop()
        transformed_orelse = self._visit_stmt_list(node.orelse) if node.orelse else []

        last_body_line = getattr(node.body[-1], 'end_lineno', None) or getattr(node.body[-1], 'lineno', node.lineno)
        end_line = getattr(node, 'end_lineno', None) or last_body_line

        assign_ctx = ast.Assign(
            targets=[ast.Name(id=ctx_var, ctx=ast.Store())],
            value=ast.Call(
                func=ast.Name(id='__codelens_begin_while_loop', ctx=ast.Load()),
                args=[
                    ast.Constant(value=cond_text),
                    ast.List(elts=[ast.Constant(value=v) for v in watched_vars], ctx=ast.Load()),
                    ast.Constant(value=header_text),
                    ast.Constant(value=node.lineno)
                ],
                keywords=[]
            )
        )

        cond_begin_call = ast.Call(
            func=ast.Name(id='__codelens_while_cond_begin', ctx=ast.Load()),
            args=[ast.Name(id=ctx_var, ctx=ast.Load())],
            keywords=[]
        )
        cond_eval_call = ast.Call(
            func=ast.Name(id='__codelens_eval_while_cond', ctx=ast.Load()),
            args=[
                ast.Name(id=ctx_var, ctx=ast.Load()),
                transformed_test,
                ast.Constant(value=test_ast_id),
                ast.Constant(value=node.lineno)
            ],
            keywords=[]
        )
        test_expr = ast.BoolOp(op=ast.And(), values=[cond_begin_call, cond_eval_call])

        iter_start_stmt = ast.Expr(value=ast.Call(
            func=ast.Name(id='__codelens_while_iter_start', ctx=ast.Load()),
            args=[
                ast.Name(id=ctx_var, ctx=ast.Load()),
                ast.Constant(value=node.lineno)
            ],
            keywords=[]
        ))
        iter_end_stmt = ast.Expr(value=ast.Call(
            func=ast.Name(id='__codelens_while_iter_end', ctx=ast.Load()),
            args=[
                ast.Name(id=ctx_var, ctx=ast.Load()),
                ast.Constant(value=last_body_line)
            ],
            keywords=[]
        ))

        wrapped_body = [
            ast.Try(
                body=[iter_start_stmt] + transformed_body,
                handlers=[],
                orelse=[],
                finalbody=[iter_end_stmt]
            )
        ]

        while_stmt = ast.While(
            test=test_expr,
            body=wrapped_body,
            orelse=transformed_orelse
        )

        end_loop_stmt = ast.Expr(value=ast.Call(
            func=ast.Name(id='__codelens_end_while_loop', ctx=ast.Load()),
            args=[
                ast.Name(id=ctx_var, ctx=ast.Load()),
                ast.Constant(value=end_line)
            ],
            keywords=[]
        ))

        try_stmt = ast.Try(
            body=[while_stmt],
            handlers=[],
            orelse=[],
            finalbody=[end_loop_stmt]
        )

        return [assign_ctx, try_stmt]

    def visit_Call(self, node):
        if isinstance(node.func, ast.Name) and node.func.id == 'print':
            line = node.lineno
            total_args = len(node.args)
            new_args = []
            for idx, arg in enumerate(node.args):
                source_kind = "expression"
                var_name = None
                expr_str = None

                if isinstance(arg, ast.Name):
                    source_kind = "variable"
                    var_name = arg.id
                elif isinstance(arg, ast.Constant):
                    source_kind = "literal"
                elif (
                    isinstance(arg, ast.UnaryOp)
                    and isinstance(arg.op, (ast.UAdd, ast.USub))
                    and isinstance(arg.operand, ast.Constant)
                ):
                    source_kind = "literal"
                else:
                    source_kind = "expression"
                    expr_str = self._safe_unparse(arg)

                transformed_arg = self.visit(arg)
                source_ast_id = getattr(transformed_arg, '_codelens_ast_id', None)

                wrapped_arg = ast.Call(
                    func=ast.Name(id='__codelens_record_print_arg', ctx=ast.Load()),
                    args=[
                        transformed_arg,
                        ast.Constant(value=source_kind),
                        ast.Constant(value=var_name),
                        ast.Constant(value=expr_str),
                        ast.Constant(value=source_ast_id),
                        ast.Constant(value=idx),
                        ast.Constant(value=total_args),
                        ast.Constant(value=line)
                    ],
                    keywords=[]
                )
                new_args.append(wrapped_arg)
            node.args = new_args
            for i, kw in enumerate(node.keywords):
                node.keywords[i] = self.visit(kw)
            return node
        self.generic_visit(node)
        return node

def __codelens_isolated_exec(code_str):
    events = []
    event_by_id = {}
    active_expr_by_ast_id = {}
    known_vars = set()
    current_var_values = {}
    order_counter = [0]
    print_group_counter = [0]
    current_print_group = [None]
    cond_counter = [0]
    cond_stack = []
    branch_stack = []
    loop_counter = [0]
    loop_stack = []

    def append_event(ev):
        if (
            cond_stack
            and cond_stack[-1].get('in_test_index') is not None
            and ev.get('type') not in (
                'conditionalStart',
                'conditionEvaluate',
                'branchEnter',
                'branchExit',
                'conditionalComplete',
            )
        ):
            active_cond = cond_stack[-1]
            t_idx = active_cond['in_test_index']
            t_branch = active_cond['branches'][t_idx]
            if 'conditionId' not in ev:
                ev['conditionId'] = active_cond['conditionId']
            if 'branchId' not in ev:
                ev['branchId'] = t_branch['branchId']
            if 'conditionPhase' not in ev:
                ev['conditionPhase'] = 'test'

        if branch_stack:
            top_branch = branch_stack[-1]
            if 'branchId' not in ev:
                ev['branchId'] = top_branch['branchId']
            if 'conditionId' not in ev:
                ev['conditionId'] = top_branch['conditionId']
            if 'parentBranchId' not in ev:
                ev['parentBranchId'] = top_branch['branchId']
            if 'parentConditionId' not in ev:
                ev['parentConditionId'] = top_branch['conditionId']
            if 'depth' not in ev:
                ev['depth'] = len(branch_stack)
            if 'branchStack' not in ev:
                ev['branchStack'] = [dict(b) for b in branch_stack]
        else:
            if 'depth' not in ev:
                ev['depth'] = 0

        if loop_stack:
            top_loop = loop_stack[-1]
            if 'loopId' not in ev:
                ev['loopId'] = top_loop['loopId']
            if 'loopPhase' not in ev:
                ev['loopPhase'] = 'condition' if top_loop.get('in_condition') else 'body'
            active_iter_idx = top_loop['eval_count'] if top_loop.get('in_condition') else top_loop['iteration_index']
            if 'iterationIndex' not in ev and active_iter_idx >= 0:
                ev['iterationIndex'] = active_iter_idx
            if 'iterationNumber' not in ev and active_iter_idx >= 0:
                ev['iterationNumber'] = active_iter_idx + 1
            if 'totalIterations' not in ev:
                ev['totalIterations'] = top_loop['total_iterations']
            if 'loopDepth' not in ev:
                ev['loopDepth'] = top_loop.get('loopDepth', len(loop_stack) - 1)
            if 'loopType' not in ev:
                ev['loopType'] = top_loop.get('loopType', 'while' if top_loop.get('loopKind') == 'while' else 'for')
            if 'parentLoopId' not in ev:
                ev['parentLoopId'] = top_loop.get('parentLoopId') if 'parentLoopId' in top_loop else (loop_stack[-2]['loopId'] if len(loop_stack) > 1 else None)
            if 'entryEventId' not in ev and top_loop.get('entry_event_id') is not None:
                ev['entryEventId'] = top_loop.get('entry_event_id')
            if 'actualIterationValue' not in ev and top_loop.get('has_value'):
                ev['actualIterationValue'] = top_loop.get('last_value')

        events.append(ev)
        event_by_id[ev['id']] = ev

    def record_assign(target_name, value, source_var_name, is_literal, source_ast_id, line):
        order = order_counter[0]
        order_counter[0] += 1
        event_id = f'event:{order}'

        expr_ref = active_expr_by_ast_id.pop(source_ast_id, None) if source_ast_id else None
        source_expr_id = expr_ref[0] if expr_ref else None
        source_event_id = expr_ref[1] if expr_ref else None

        if source_event_id and source_event_id in event_by_id:
            source_ev = event_by_id[source_event_id]
            source_ev['parentEventId'] = event_id
            source_ev['targetVariable'] = {
                'id': f'variable:{target_name}',
                'name': target_name
            }

        # 1. Assignment from existing variable: y = x
        if source_var_name is not None:
            ev = {
                'id': event_id,
                'type': 'assignment',
                'order': order,
                'sourceLine': line,
                'sourceVariable': {
                    'id': f'variable:{source_var_name}',
                    'name': source_var_name,
                    'value': value
                },
                'targetVariable': {
                    'id': f'variable:{target_name}',
                    'name': target_name,
                    'value': value
                }
            }
            if target_name in known_vars:
                ev['previousValue'] = current_var_values.get(target_name)
            append_event(ev)
            known_vars.add(target_name)
            current_var_values[target_name] = value
        elif target_name not in known_vars:
            # 2. First definition of target_name
            if is_literal:
                append_event({
                    'id': event_id,
                    'type': 'variableCreate',
                    'order': order,
                    'sourceLine': line,
                    'variable': {
                        'id': f'variable:{target_name}',
                        'name': target_name,
                        'value': value
                    }
                })
            else:
                ev = {
                    'id': event_id,
                    'type': 'assignment',
                    'order': order,
                    'sourceLine': line,
                    'targetVariable': {
                        'id': f'variable:{target_name}',
                        'name': target_name,
                        'value': value
                    },
                    'resultValue': value
                }
                if source_expr_id is not None:
                    ev['sourceExpressionId'] = source_expr_id
                append_event(ev)
            known_vars.add(target_name)
            current_var_values[target_name] = value
        else:
            # 3. Variable re-assignment: x = 25 or x = x + y
            prev_val = current_var_values.get(target_name)
            ev = {
                'id': event_id,
                'type': 'assignment',
                'order': order,
                'sourceLine': line,
                'targetVariable': {
                    'id': f'variable:{target_name}',
                    'name': target_name,
                    'value': value
                },
                'resultValue': value,
                'previousValue': prev_val
            }
            if source_expr_id is not None:
                ev['sourceExpressionId'] = source_expr_id
            append_event(ev)
            current_var_values[target_name] = value

        return value

    def record_binop(op, left, right, left_name, right_name, left_ast_id, right_ast_id, ast_id, line):
        order = order_counter[0]
        order_counter[0] += 1
        event_id = f'event:{order}'
        expr_id = f'expr:{order}'

        if op == '+':
            res = left + right
        elif op == '-':
            res = left - right
        elif op == '*':
            res = left * right
        elif op == '/':
            raw_res = left / right
            res = int(raw_res) if (isinstance(raw_res, float) and raw_res.is_integer()) else raw_res
        else:
            res = None

        left_expr_ref = active_expr_by_ast_id.pop(left_ast_id, None) if left_ast_id else None
        right_expr_ref = active_expr_by_ast_id.pop(right_ast_id, None) if right_ast_id else None

        left_obj = {'value': left}
        if left_name is not None:
            left_obj['id'] = f'variable:{left_name}'
            left_obj['name'] = left_name
        if left_expr_ref is not None:
            left_obj['expressionId'] = left_expr_ref[0]
            if left_expr_ref[1] in event_by_id:
                event_by_id[left_expr_ref[1]]['parentEventId'] = event_id
                event_by_id[left_expr_ref[1]]['parentExpressionId'] = expr_id

        right_obj = {'value': right}
        if right_name is not None:
            right_obj['id'] = f'variable:{right_name}'
            right_obj['name'] = right_name
        if right_expr_ref is not None:
            right_obj['expressionId'] = right_expr_ref[0]
            if right_expr_ref[1] in event_by_id:
                event_by_id[right_expr_ref[1]]['parentEventId'] = event_id
                event_by_id[right_expr_ref[1]]['parentExpressionId'] = expr_id

        append_event({
            'id': event_id,
            'type': 'binaryOperation',
            'expressionId': expr_id,
            'order': order,
            'sourceLine': line,
            'operator': op,
            'left': left_obj,
            'right': right_obj,
            'result': {
                'value': res
            }
        })
        if ast_id is not None:
            active_expr_by_ast_id[ast_id] = (expr_id, event_id)
        return res

    def record_add(left, right, left_name, right_name, left_ast_id, right_ast_id, ast_id, line):
        return record_binop('+', left, right, left_name, right_name, left_ast_id, right_ast_id, ast_id, line)

    def record_sub(left, right, left_name, right_name, left_ast_id, right_ast_id, ast_id, line):
        return record_binop('-', left, right, left_name, right_name, left_ast_id, right_ast_id, ast_id, line)

    def record_mult(left, right, left_name, right_name, left_ast_id, right_ast_id, ast_id, line):
        return record_binop('*', left, right, left_name, right_name, left_ast_id, right_ast_id, ast_id, line)

    def record_div(left, right, left_name, right_name, left_ast_id, right_ast_id, ast_id, line):
        return record_binop('/', left, right, left_name, right_name, left_ast_id, right_ast_id, ast_id, line)

    def record_augassign(target_name, op_str, current_val, rhs_val, rhs_name, rhs_ast_id, line):
        bin_ast_id = f'aug_{target_name}_{order_counter[0]}'
        res = record_binop(op_str, current_val, rhs_val, target_name, rhs_name, None, rhs_ast_id, bin_ast_id, line)
        return record_assign(target_name, res, None, False, bin_ast_id, line)

    def _eval_cmp_op(op, left, right):
        if op == '==':
            return bool(left == right)
        if op == '!=':
            return bool(left != right)
        if op == '>':
            return bool(left > right)
        if op == '<':
            return bool(left < right)
        if op == '>=':
            return bool(left >= right)
        if op == '<=':
            return bool(left <= right)
        raise ValueError(f'Unsupported comparison operator: {op}')

    def record_compare(op, left, right, left_name, right_name, left_ast_id, right_ast_id, ast_id, line):
        order = order_counter[0]
        order_counter[0] += 1
        event_id = f'event:{order}'
        expr_id = f'expr:{order}'

        res = _eval_cmp_op(op, left, right)

        left_expr_ref = active_expr_by_ast_id.pop(left_ast_id, None) if left_ast_id else None
        right_expr_ref = active_expr_by_ast_id.pop(right_ast_id, None) if right_ast_id else None

        left_obj = {'value': left}
        if left_name is not None:
            left_obj['id'] = f'variable:{left_name}'
            left_obj['name'] = left_name
        if left_expr_ref is not None:
            left_obj['expressionId'] = left_expr_ref[0]
            if left_expr_ref[1] in event_by_id:
                event_by_id[left_expr_ref[1]]['parentEventId'] = event_id
                event_by_id[left_expr_ref[1]]['parentExpressionId'] = expr_id

        right_obj = {'value': right}
        if right_name is not None:
            right_obj['id'] = f'variable:{right_name}'
            right_obj['name'] = right_name
        if right_expr_ref is not None:
            right_obj['expressionId'] = right_expr_ref[0]
            if right_expr_ref[1] in event_by_id:
                event_by_id[right_expr_ref[1]]['parentEventId'] = event_id
                event_by_id[right_expr_ref[1]]['parentExpressionId'] = expr_id

        append_event({
            'id': event_id,
            'type': 'comparison',
            'expressionId': expr_id,
            'order': order,
            'sourceLine': line,
            'operator': op,
            'left': left_obj,
            'right': right_obj,
            'result': {
                'value': res
            }
        })
        if ast_id is not None:
            active_expr_by_ast_id[ast_id] = (expr_id, event_id)
        return res

    def record_chained_compare(ops_list, term_specs, ast_id, line):
        # Evaluates terms left-to-right lazily with exact Python short-circuit semantics
        prev_thunk, prev_name, prev_expr, prev_ast_id = term_specs[0]
        prev_val = prev_thunk()
        prev_expr_ref = active_expr_by_ast_id.pop(prev_ast_id, None) if prev_ast_id else None

        final_result = True
        last_expr_id = None
        last_event_id = None

        for idx, op in enumerate(ops_list):
            curr_thunk, curr_name, curr_expr, curr_ast_id = term_specs[idx + 1]
            curr_val = curr_thunk()
            curr_expr_ref = active_expr_by_ast_id.pop(curr_ast_id, None) if curr_ast_id else None

            order = order_counter[0]
            order_counter[0] += 1
            event_id = f'event:{order}'
            expr_id = f'expr:{order}'
            step_res = _eval_cmp_op(op, prev_val, curr_val)

            left_obj = {'value': prev_val}
            if prev_name is not None:
                left_obj['id'] = f'variable:{prev_name}'
                left_obj['name'] = prev_name
            if prev_expr_ref is not None:
                left_obj['expressionId'] = prev_expr_ref[0]
                if prev_expr_ref[1] in event_by_id:
                    event_by_id[prev_expr_ref[1]]['parentEventId'] = event_id
                    event_by_id[prev_expr_ref[1]]['parentExpressionId'] = expr_id

            right_obj = {'value': curr_val}
            if curr_name is not None:
                right_obj['id'] = f'variable:{curr_name}'
                right_obj['name'] = curr_name
            if curr_expr_ref is not None:
                right_obj['expressionId'] = curr_expr_ref[0]
                if curr_expr_ref[1] in event_by_id:
                    event_by_id[curr_expr_ref[1]]['parentEventId'] = event_id
                    event_by_id[curr_expr_ref[1]]['parentExpressionId'] = expr_id

            append_event({
                'id': event_id,
                'type': 'comparison',
                'expressionId': expr_id,
                'order': order,
                'sourceLine': line,
                'operator': op,
                'left': left_obj,
                'right': right_obj,
                'result': {
                    'value': step_res
                }
            })
            last_expr_id = expr_id
            last_event_id = event_id

            if not step_res:
                final_result = False
                break

            prev_val = curr_val
            prev_name = curr_name
            prev_expr_ref = curr_expr_ref

        if ast_id is not None and last_expr_id is not None:
            active_expr_by_ast_id[ast_id] = (last_expr_id, last_event_id)
        return final_result

    def record_boolop(op, arg_specs, ast_id, line):
        # Evaluates operands strictly in order with genuine Python short-circuiting and value preservation
        operands_meta = []
        child_event_ids = []
        eval_order = 0
        short_circuited = False
        deciding_index = len(arg_specs) - 1
        final_val = None

        for idx, (thunk, name, expr_str, sub_ast_id) in enumerate(arg_specs):
            if short_circuited:
                op_entry = {
                    'index': idx,
                    'evaluated': False,
                    'skipped': True,
                }
                if name is not None:
                    op_entry['id'] = f'variable:{name}'
                    op_entry['name'] = name
                if expr_str is not None:
                    op_entry['expression'] = expr_str
                operands_meta.append(op_entry)
                continue

            val = thunk()
            sub_expr_ref = active_expr_by_ast_id.pop(sub_ast_id, None) if sub_ast_id else None
            truth = bool(val)

            op_entry = {
                'index': idx,
                'value': val,
                'truthiness': truth,
                'evaluated': True,
                'skipped': False,
                'evaluationOrder': eval_order,
            }
            eval_order += 1
            if name is not None:
                op_entry['id'] = f'variable:{name}'
                op_entry['name'] = name
            if expr_str is not None:
                op_entry['expression'] = expr_str
            if sub_expr_ref is not None:
                op_entry['expressionId'] = sub_expr_ref[0]
                child_event_ids.append(sub_expr_ref[1])

            operands_meta.append(op_entry)
            final_val = val
            deciding_index = idx

            if op == 'and' and not truth and idx < len(arg_specs) - 1:
                short_circuited = True
            elif op == 'or' and truth and idx < len(arg_specs) - 1:
                short_circuited = True

        order = order_counter[0]
        order_counter[0] += 1
        event_id = f'event:{order}'
        expr_id = f'expr:{order}'

        for child_ev_id in child_event_ids:
            if child_ev_id in event_by_id:
                event_by_id[child_ev_id]['parentEventId'] = event_id
                event_by_id[child_ev_id]['parentExpressionId'] = expr_id

        append_event({
            'id': event_id,
            'type': 'booleanOperation',
            'expressionId': expr_id,
            'order': order,
            'sourceLine': line,
            'operator': op,
            'operands': operands_meta,
            'result': {
                'value': final_val,
                'truthiness': bool(final_val),
            },
            'shortCircuited': short_circuited,
            'decidingOperandIndex': deciding_index,
        })
        if ast_id is not None:
            active_expr_by_ast_id[ast_id] = (expr_id, event_id)
        return final_val

    def record_not(val, op_name, op_expr, op_ast_id, ast_id, line):
        order = order_counter[0]
        order_counter[0] += 1
        event_id = f'event:{order}'
        expr_id = f'expr:{order}'

        sub_expr_ref = active_expr_by_ast_id.pop(op_ast_id, None) if op_ast_id else None
        truth = bool(val)
        res = not truth

        op_entry = {
            'index': 0,
            'value': val,
            'truthiness': truth,
            'evaluated': True,
            'skipped': False,
            'evaluationOrder': 0,
        }
        if op_name is not None:
            op_entry['id'] = f'variable:{op_name}'
            op_entry['name'] = op_name
        if op_expr is not None:
            op_entry['expression'] = op_expr
        if sub_expr_ref is not None:
            op_entry['expressionId'] = sub_expr_ref[0]
            if sub_expr_ref[1] in event_by_id:
                event_by_id[sub_expr_ref[1]]['parentEventId'] = event_id
                event_by_id[sub_expr_ref[1]]['parentExpressionId'] = expr_id

        append_event({
            'id': event_id,
            'type': 'booleanOperation',
            'expressionId': expr_id,
            'order': order,
            'sourceLine': line,
            'operator': 'not',
            'operands': [op_entry],
            'result': {
                'value': res,
                'truthiness': res,
            },
            'shortCircuited': False,
            'decidingOperandIndex': 0,
        })
        if ast_id is not None:
            active_expr_by_ast_id[ast_id] = (expr_id, event_id)
        return res

    def _snapshot_branches(cond_state):
        return [
            {
                'branchId': b['branchId'],
                'branchKind': b['branchKind'],
                'branchIndex': b['branchIndex'],
                'conditionText': b['conditionText'],
                'sourceLine': b['sourceLine'],
                'status': b['status'],
            }
            for b in cond_state['branches']
        ]

    def _format_cond_val(v):
        if isinstance(v, bool):
            return 'True' if v else 'False'
        if v is None:
            return 'None'
        if isinstance(v, str):
            return repr(v)
        return str(v)

    def begin_cond(branch_specs, line):
        cond_counter[0] += 1
        cond_id = f"cond:{cond_counter[0]}"
        branches = []
        watched_all = []
        seen_vars = set()
        for idx, spec in enumerate(branch_specs):
            w_vars = list(spec.get('watchedVars') or [])
            for v in w_vars:
                if v not in seen_vars:
                    seen_vars.add(v)
                    watched_all.append(v)
            branches.append({
                'branchId': f"{cond_id}:branch:{idx}",
                'branchKind': spec['kind'],
                'branchIndex': idx,
                'conditionText': spec['conditionText'],
                'sourceLine': spec['line'],
                'watchedVars': w_vars,
                'status': 'pending',
            })
        cond_state = {
            'conditionId': cond_id,
            'branches': branches,
            'entered': False,
            'exited': False,
            'selectedBranchIndex': None,
            'in_test_index': None,
            'line': line,
        }
        cond_stack.append(cond_state)

        header_text = f"if {branches[0]['conditionText']}" if branches else 'if condition'
        var_snapshot = {
            v: current_var_values[v]
            for v in watched_all
            if v in current_var_values
        }
        order = order_counter[0]
        order_counter[0] += 1
        append_event({
            'id': f'event:{order}',
            'type': 'conditionalStart',
            'order': order,
            'sourceLine': line,
            'conditionId': cond_id,
            'headerText': header_text,
            'watchedVariables': watched_all,
            'variableSnapshot': var_snapshot,
            'branches': _snapshot_branches(cond_state),
        })

    def cond_test_begin(branch_idx):
        if cond_stack:
            cond_stack[-1]['in_test_index'] = branch_idx
        return True

    def eval_cond(branch_idx, raw_val, test_ast_id, line):
        cond_state = cond_stack[-1]
        cond_state['in_test_index'] = None
        cond_id = cond_state['conditionId']
        branch = cond_state['branches'][branch_idx]
        result_bool = bool(raw_val)

        order = order_counter[0]
        order_counter[0] += 1
        event_id = f'event:{order}'

        expr_ref = active_expr_by_ast_id.pop(test_ast_id, None) if test_ast_id else None
        source_expr_id = expr_ref[0] if expr_ref else None
        source_ev = event_by_id.get(expr_ref[1]) if expr_ref else None
        if source_ev is not None:
            source_ev['parentEventId'] = event_id

        evaluated_text = None
        if source_ev is not None:
            if source_ev.get('type') == 'comparison':
                l_val = _format_cond_val(source_ev['left'].get('value'))
                r_val = _format_cond_val(source_ev['right'].get('value'))
                evaluated_text = f"{l_val} {source_ev.get('operator')} {r_val} → {'True' if result_bool else 'False'}"
            elif source_ev.get('type') == 'booleanOperation':
                op_name = source_ev.get('operator')
                if op_name == 'not' and source_ev.get('operands'):
                    first_op = source_ev['operands'][0]
                    evaluated_text = f"not {_format_cond_val(first_op.get('value'))} → {'True' if result_bool else 'False'}"
                else:
                    parts = []
                    for op_item in source_ev.get('operands', []):
                        if op_item.get('skipped'):
                            parts.append('SKIP')
                        else:
                            parts.append(_format_cond_val(op_item.get('value')))
                    evaluated_text = f" {op_name} ".join(parts) + f" → {'True' if result_bool else 'False'}"
        if evaluated_text is None:
            evaluated_text = f"{_format_cond_val(raw_val)} → {'True' if result_bool else 'False'}"

        w_vars = branch.get('watchedVars') or []
        var_snapshot = {
            v: current_var_values[v]
            for v in w_vars
            if v in current_var_values
        }

        branch['status'] = 'selected' if result_bool else 'evaluated_false'
        if result_bool:
            for j in range(branch_idx + 1, len(cond_state['branches'])):
                cond_state['branches'][j]['status'] = 'not_evaluated'

        ev = {
            'id': event_id,
            'type': 'conditionEvaluate',
            'order': order,
            'sourceLine': line,
            'conditionId': cond_id,
            'branchId': branch['branchId'],
            'branchKind': branch['branchKind'],
            'branchIndex': branch_idx,
            'conditionText': branch['conditionText'],
            'evaluatedText': evaluated_text,
            'watchedVariables': w_vars,
            'variableSnapshot': var_snapshot,
            'rawValue': raw_val,
            'result': result_bool,
            'branches': _snapshot_branches(cond_state),
        }
        if source_expr_id is not None:
            ev['sourceExpressionId'] = source_expr_id
        append_event(ev)
        return result_bool

    def enter_branch(branch_idx, line):
        cond_state = cond_stack[-1]
        cond_id = cond_state['conditionId']
        branch = cond_state['branches'][branch_idx]
        branch['status'] = 'selected'
        for j in range(branch_idx + 1, len(cond_state['branches'])):
            if cond_state['branches'][j]['status'] == 'pending':
                cond_state['branches'][j]['status'] = 'not_evaluated'

        cond_state['entered'] = True
        cond_state['selectedBranchIndex'] = branch_idx

        order = order_counter[0]
        order_counter[0] += 1
        event_id = f'event:{order}'
        label = 'else' if branch['branchKind'] == 'else' else f"{branch['branchKind']} {branch['conditionText']}"

        ev = {
            'id': event_id,
            'type': 'branchEnter',
            'order': order,
            'sourceLine': line,
            'conditionId': cond_id,
            'branchId': branch['branchId'],
            'selectedBranchId': branch['branchId'],
            'selectedBranchKind': branch['branchKind'],
            'selectedBranchIndex': branch_idx,
            'selectedBranchLabel': label,
            'branches': _snapshot_branches(cond_state),
        }
        if branch['branchKind'] != 'else':
            ev['conditionResult'] = True
        append_event(ev)

        branch_stack.append({
            'conditionId': cond_id,
            'branchId': branch['branchId'],
            'branchKind': branch['branchKind'],
            'branchLabel': label,
            'depth': len(branch_stack),
        })

    def exit_branch(branch_idx, line):
        cond_state = cond_stack[-1]
        if cond_state['exited']:
            return
        cond_id = cond_state['conditionId']
        branch = cond_state['branches'][branch_idx]
        if branch_stack and branch_stack[-1]['branchId'] == branch['branchId']:
            branch_stack.pop()
        cond_state['exited'] = True

        if loop_stack and loop_stack[-1].get('unwinding_control_transfer'):
            return

        order = order_counter[0]
        order_counter[0] += 1
        event_id = f'event:{order}'
        append_event({
            'id': event_id,
            'type': 'branchExit',
            'order': order,
            'sourceLine': line,
            'conditionId': cond_id,
            'branchId': branch['branchId'],
            'selectedBranchId': branch['branchId'],
            'selectedBranchKind': branch['branchKind'],
            'selectedBranchIndex': branch_idx,
            'reason': 'branch_completed',
            'branches': _snapshot_branches(cond_state),
        })

    def end_cond(line):
        if not cond_stack:
            return
        cond_state = cond_stack[-1]
        cond_state['in_test_index'] = None
        cond_id = cond_state['conditionId']

        # Ensure branch_stack stays balanced even if an exception occurred inside the branch
        if cond_state['entered'] and not cond_state['exited']:
            exit_branch(cond_state['selectedBranchIndex'], line)
        elif not cond_state['entered']:
            for b in cond_state['branches']:
                if b['status'] == 'pending':
                    b['status'] = 'not_evaluated'
            order = order_counter[0]
            order_counter[0] += 1
            event_id = f'event:{order}'
            append_event({
                'id': event_id,
                'type': 'branchExit',
                'order': order,
                'sourceLine': line,
                'conditionId': cond_id,
                'branchId': cond_id,
                'selectedBranchId': None,
                'selectedBranchKind': None,
                'selectedBranchIndex': None,
                'reason': 'no_matching_branch',
                'branches': _snapshot_branches(cond_state),
            })

        is_unwinding = bool(loop_stack and loop_stack[-1].get('unwinding_control_transfer'))
        if not is_unwinding:
            sel_idx = cond_state.get('selectedBranchIndex')
            sel_branch = cond_state['branches'][sel_idx] if sel_idx is not None else None
            order = order_counter[0]
            order_counter[0] += 1
            append_event({
                'id': f'event:{order}',
                'type': 'conditionalComplete',
                'order': order,
                'sourceLine': line,
                'conditionId': cond_id,
                'branchId': sel_branch['branchId'] if sel_branch else cond_id,
                'selectedBranchId': sel_branch['branchId'] if sel_branch else None,
                'selectedBranchKind': sel_branch['branchKind'] if sel_branch else None,
                'selectedBranchIndex': sel_idx,
                'reason': 'branch_completed' if sel_branch else 'no_matching_branch',
                'branches': _snapshot_branches(cond_state),
            })

        cond_stack.pop()

    def begin_loop(iterable_val, target_name, header_text, line):
        loop_counter[0] += 1
        loop_id = f'loop:{loop_counter[0]}'
        parent_loop_id = loop_stack[-1]['loopId'] if loop_stack else None
        loop_depth = len(loop_stack)

        is_range = isinstance(iterable_val, range)
        loop_kind = 'for_range' if is_range else 'for_iterable'
        range_spec = None
        if is_range:
            range_spec = {
                'start': iterable_val.start,
                'stop': iterable_val.stop,
                'step': iterable_val.step,
            }

        total_iterations = None
        try:
            total_iterations = len(iterable_val)
        except Exception:
            total_iterations = None

        order = order_counter[0]
        order_counter[0] += 1
        event_id = f'event:{order}'

        ctx = {
            'loopId': loop_id,
            'parentLoopId': parent_loop_id,
            'loopDepth': loop_depth,
            'loopType': 'for',
            'loopKind': loop_kind,
            'entry_event_id': event_id,
            'target_name': target_name,
            'header_text': header_text,
            'range_spec': range_spec,
            'total_iterations': total_iterations,
            'iterable': iterable_val,
            'iteration_index': -1,
            'completed': 0,
            'has_next': False,
            'last_value': None,
            'has_value': False,
            'interrupted': None,
            'terminated_by': None,
            'unwinding_control_transfer': False,
            'last_skipped_lines': [],
            'interrupted_iter_number': None,
        }

        ev = {
            'id': event_id,
            'type': 'loopStart',
            'order': order,
            'sourceLine': line,
            'loopId': loop_id,
            'parentLoopId': parent_loop_id,
            'loopDepth': loop_depth,
            'loopType': 'for',
            'loopKind': loop_kind,
            'headerText': header_text,
            'entryEventId': event_id,
            'loopVariable': {
                'id': f'variable:{target_name}',
                'name': target_name,
            },
            'totalIterations': total_iterations,
        }
        if range_spec is not None:
            ev['rangeSpec'] = range_spec
        append_event(ev)

        loop_stack.append(ctx)
        return ctx

    def iter_loop(ctx):
        it = iter(ctx['iterable'])
        try:
            current = next(it)
        except StopIteration:
            ctx['has_next'] = False
            return

        while True:
            try:
                nxt = next(it)
                ctx['has_next'] = True
            except StopIteration:
                nxt = None
                ctx['has_next'] = False

            yield current
            if not ctx['has_next']:
                break
            current = nxt

    def loop_iter_start(ctx, val, line):
        ctx['interrupted'] = None
        ctx['unwinding_control_transfer'] = False
        ctx['last_skipped_lines'] = []
        ctx['iteration_index'] += 1
        iter_idx = ctx['iteration_index']
        target_name = ctx['target_name']

        has_prev = target_name in known_vars
        prev_val = current_var_values.get(target_name) if has_prev else None
        known_vars.add(target_name)
        current_var_values[target_name] = val
        ctx['last_value'] = val
        ctx['has_value'] = True

        order = order_counter[0]
        order_counter[0] += 1
        event_id = f'event:{order}'
        ev = {
            'id': event_id,
            'type': 'loopIterationStart',
            'order': order,
            'sourceLine': line,
            'loopId': ctx['loopId'],
            'parentLoopId': ctx['parentLoopId'],
            'loopDepth': ctx['loopDepth'],
            'loopType': 'for',
            'entryEventId': ctx['entry_event_id'],
            'iterationIndex': iter_idx,
            'iterationNumber': iter_idx + 1,
            'totalIterations': ctx['total_iterations'],
            'actualIterationValue': val,
            'loopVariable': {
                'id': f'variable:{target_name}',
                'name': target_name,
                'value': val,
            },
            'variableSnapshot': dict(current_var_values),
        }
        if has_prev:
            ev['previousValue'] = prev_val
        append_event(ev)

    def loop_iter_end(ctx, line):
        ctx['unwinding_control_transfer'] = False
        iter_idx = ctx['iteration_index']
        if ctx.get('interrupted') == 'break':
            ctx['completed'] = max(0, iter_idx)
            return
        ctx['completed'] = iter_idx + 1
        target_name = ctx['target_name']
        val = ctx['last_value']

        order = order_counter[0]
        order_counter[0] += 1
        event_id = f'event:{order}'
        ev = {
            'id': event_id,
            'type': 'loopIterationEnd',
            'order': order,
            'sourceLine': line,
            'loopId': ctx['loopId'],
            'parentLoopId': ctx['parentLoopId'],
            'loopDepth': ctx['loopDepth'],
            'loopType': 'for',
            'entryEventId': ctx['entry_event_id'],
            'iterationIndex': iter_idx,
            'iterationNumber': iter_idx + 1,
            'totalIterations': ctx['total_iterations'],
            'actualIterationValue': val,
            'loopVariable': {
                'id': f'variable:{target_name}',
                'name': target_name,
                'value': val,
            },
            'willContinue': bool(ctx['has_next']),
            'variableSnapshot': dict(current_var_values),
        }
        if ctx.get('interrupted') == 'continue':
            ev['interruptedBy'] = 'continue'
            ev['controlTransferType'] = 'continue'
            ev['controlFlowTargetLoopId'] = ctx['loopId']
            ev['skippedSourceLines'] = list(ctx.get('last_skipped_lines', []))
            ev['nextExecutionTarget'] = 'next_iteration' if ctx['has_next'] else 'after_loop'
        append_event(ev)

    def end_loop(ctx, line):
        ctx['unwinding_control_transfer'] = False
        if loop_stack and loop_stack[-1]['loopId'] == ctx['loopId']:
            loop_stack.pop()

        target_name = ctx['target_name']
        order = order_counter[0]
        order_counter[0] += 1
        event_id = f'event:{order}'
        loop_var_obj = {
            'id': f'variable:{target_name}',
            'name': target_name,
        }
        if ctx['has_value']:
            loop_var_obj['value'] = ctx['last_value']

        terminated_by_break = ctx.get('terminated_by') == 'break'
        ev = {
            'id': event_id,
            'type': 'loopComplete',
            'order': order,
            'sourceLine': line,
            'loopId': ctx['loopId'],
            'parentLoopId': ctx['parentLoopId'],
            'loopDepth': ctx['loopDepth'],
            'loopType': 'for',
            'entryEventId': ctx['entry_event_id'],
            'exitEventId': event_id,
            'totalIterations': ctx['total_iterations'],
            'completedIterations': ctx['completed'],
            'terminationReason': 'break' if terminated_by_break else 'exhausted',
            'loopVariable': loop_var_obj,
            'variableSnapshot': dict(current_var_values),
        }
        if ctx['has_value']:
            ev['actualIterationValue'] = ctx['last_value']
        if terminated_by_break:
            ev['controlTransferType'] = 'break'
            ev['controlFlowTargetLoopId'] = ctx['loopId']
            if ctx.get('interrupted_iter_number') is not None:
                ev['interruptedIterationNumber'] = ctx['interrupted_iter_number']
        append_event(ev)

    def _build_while_var_ref(ctx):
        primary_var = ctx['primary_var']
        if primary_var is None:
            return None
        ref = {
            'id': f'variable:{primary_var}',
            'name': primary_var,
        }
        if primary_var in current_var_values:
            ref['value'] = current_var_values[primary_var]
        return ref

    def begin_while_loop(cond_text, watched_vars, header_text, line):
        loop_counter[0] += 1
        loop_id = f'loop:{loop_counter[0]}'
        parent_loop_id = loop_stack[-1]['loopId'] if loop_stack else None
        loop_depth = len(loop_stack)
        primary_var = watched_vars[0] if watched_vars else None

        order = order_counter[0]
        order_counter[0] += 1
        event_id = f'event:{order}'

        ctx = {
            'loopId': loop_id,
            'parentLoopId': parent_loop_id,
            'loopDepth': loop_depth,
            'loopType': 'while',
            'loopKind': 'while',
            'entry_event_id': event_id,
            'condition_text': cond_text,
            'header_text': header_text,
            'watched_vars': list(watched_vars),
            'primary_var': primary_var,
            'total_iterations': None,
            'iteration_index': -1,
            'completed': 0,
            'eval_count': 0,
            'in_condition': False,
            'last_cond_result': None,
            'interrupted': None,
            'terminated_by': None,
            'unwinding_control_transfer': False,
            'last_skipped_lines': [],
            'interrupted_iter_number': None,
        }

        while_var_ref = _build_while_var_ref(ctx)
        ev = {
            'id': event_id,
            'type': 'loopStart',
            'order': order,
            'sourceLine': line,
            'loopId': loop_id,
            'parentLoopId': parent_loop_id,
            'loopDepth': loop_depth,
            'loopType': 'while',
            'loopKind': 'while',
            'headerText': header_text,
            'entryEventId': event_id,
            'conditionText': cond_text,
            'watchedVariables': list(watched_vars),
            'loopVariable': while_var_ref,
            'totalIterations': None,
        }
        if while_var_ref is not None and 'value' in while_var_ref:
            ev['actualIterationValue'] = while_var_ref['value']
        append_event(ev)
        loop_stack.append(ctx)
        return ctx

    def while_cond_begin(ctx):
        if ctx['eval_count'] >= 500:
            raise RuntimeError('While loop exceeded maximum 500 traced condition checks')
        ctx['in_condition'] = True
        return True

    def eval_while_cond(ctx, raw_val, test_ast_id, line):
        result_bool = bool(raw_val)
        eval_idx = ctx['eval_count']

        order = order_counter[0]
        order_counter[0] += 1
        event_id = f'event:{order}'

        expr_ref = active_expr_by_ast_id.pop(test_ast_id, None) if test_ast_id else None
        source_expr_id = expr_ref[0] if expr_ref else None
        if expr_ref and expr_ref[1] in event_by_id:
            event_by_id[expr_ref[1]]['parentEventId'] = event_id

        while_var_ref = _build_while_var_ref(ctx)
        ev = {
            'id': event_id,
            'type': 'conditionEvaluate',
            'order': order,
            'sourceLine': line,
            'conditionId': ctx['loopId'],
            'branchId': f"{ctx['loopId']}:cond",
            'branchKind': 'while',
            'branchIndex': 0,
            'conditionText': ctx['condition_text'],
            'rawValue': raw_val,
            'result': result_bool,
            'branches': [],
            'loopId': ctx['loopId'],
            'parentLoopId': ctx['parentLoopId'],
            'loopDepth': ctx['loopDepth'],
            'loopType': 'while',
            'entryEventId': ctx['entry_event_id'],
            'loopPhase': 'condition',
            'iterationIndex': eval_idx,
            'iterationNumber': eval_idx + 1,
            'totalIterations': None,
        }
        if while_var_ref is not None and 'value' in while_var_ref:
            ev['actualIterationValue'] = while_var_ref['value']
        if source_expr_id is not None:
            ev['sourceExpressionId'] = source_expr_id
        append_event(ev)

        ctx['in_condition'] = False
        ctx['eval_count'] += 1
        ctx['last_cond_result'] = result_bool
        return result_bool

    def while_iter_start(ctx, line):
        ctx['interrupted'] = None
        ctx['unwinding_control_transfer'] = False
        ctx['last_skipped_lines'] = []
        ctx['iteration_index'] += 1
        iter_idx = ctx['iteration_index']

        order = order_counter[0]
        order_counter[0] += 1
        event_id = f'event:{order}'
        while_var_ref = _build_while_var_ref(ctx)
        ev = {
            'id': event_id,
            'type': 'loopIterationStart',
            'order': order,
            'sourceLine': line,
            'loopId': ctx['loopId'],
            'parentLoopId': ctx['parentLoopId'],
            'loopDepth': ctx['loopDepth'],
            'loopType': 'while',
            'entryEventId': ctx['entry_event_id'],
            'iterationIndex': iter_idx,
            'iterationNumber': iter_idx + 1,
            'totalIterations': None,
            'loopVariable': while_var_ref,
            'variableSnapshot': dict(current_var_values),
        }
        if while_var_ref is not None and 'value' in while_var_ref:
            ev['actualIterationValue'] = while_var_ref['value']
        append_event(ev)

    def while_iter_end(ctx, line):
        ctx['unwinding_control_transfer'] = False
        iter_idx = ctx['iteration_index']
        if ctx.get('interrupted') == 'break':
            ctx['completed'] = max(0, iter_idx)
            return
        ctx['completed'] = iter_idx + 1

        order = order_counter[0]
        order_counter[0] += 1
        event_id = f'event:{order}'
        while_var_ref = _build_while_var_ref(ctx)
        ev = {
            'id': event_id,
            'type': 'loopIterationEnd',
            'order': order,
            'sourceLine': line,
            'loopId': ctx['loopId'],
            'parentLoopId': ctx['parentLoopId'],
            'loopDepth': ctx['loopDepth'],
            'loopType': 'while',
            'entryEventId': ctx['entry_event_id'],
            'iterationIndex': iter_idx,
            'iterationNumber': iter_idx + 1,
            'totalIterations': None,
            'loopVariable': while_var_ref,
            'willContinue': None,
            'variableSnapshot': dict(current_var_values),
        }
        if while_var_ref is not None and 'value' in while_var_ref:
            ev['actualIterationValue'] = while_var_ref['value']
        if ctx.get('interrupted') == 'continue':
            ev['interruptedBy'] = 'continue'
            ev['controlTransferType'] = 'continue'
            ev['controlFlowTargetLoopId'] = ctx['loopId']
            ev['skippedSourceLines'] = list(ctx.get('last_skipped_lines', []))
            ev['nextExecutionTarget'] = 'condition_check'
        append_event(ev)

    def end_while_loop(ctx, line):
        ctx['in_condition'] = False
        ctx['unwinding_control_transfer'] = False
        if loop_stack and loop_stack[-1]['loopId'] == ctx['loopId']:
            loop_stack.pop()

        terminated_by_break = ctx.get('terminated_by') == 'break'
        term_reason = 'break' if terminated_by_break else ('condition_false' if ctx['last_cond_result'] is False else 'exhausted')

        order = order_counter[0]
        order_counter[0] += 1
        event_id = f'event:{order}'
        while_var_ref = _build_while_var_ref(ctx)
        ev = {
            'id': event_id,
            'type': 'loopComplete',
            'order': order,
            'sourceLine': line,
            'loopId': ctx['loopId'],
            'parentLoopId': ctx['parentLoopId'],
            'loopDepth': ctx['loopDepth'],
            'loopType': 'while',
            'entryEventId': ctx['entry_event_id'],
            'exitEventId': event_id,
            'totalIterations': None,
            'completedIterations': ctx['completed'],
            'terminationReason': term_reason,
            'loopVariable': while_var_ref,
            'variableSnapshot': dict(current_var_values),
        }
        if while_var_ref is not None and 'value' in while_var_ref:
            ev['actualIterationValue'] = while_var_ref['value']
        if terminated_by_break:
            ev['controlTransferType'] = 'break'
            ev['controlFlowTargetLoopId'] = ctx['loopId']
            if ctx.get('interrupted_iter_number') is not None:
                ev['interruptedIterationNumber'] = ctx['interrupted_iter_number']
        append_event(ev)

    def _build_transfer_loop_var(ctx):
        if ctx['loopKind'] == 'while':
            return _build_while_var_ref(ctx)
        if ctx.get('has_value'):
            return {
                'id': f"variable:{ctx['target_name']}",
                'name': ctx['target_name'],
                'value': ctx['last_value'],
            }
        return None

    def loop_break(ctx, line, skipped_lines):
        iter_idx = ctx['iteration_index']
        ctx['interrupted'] = 'break'
        ctx['terminated_by'] = 'break'
        ctx['unwinding_control_transfer'] = True
        ctx['interrupted_iter_number'] = iter_idx + 1 if iter_idx >= 0 else None
        ctx['last_skipped_lines'] = list(skipped_lines)

        order = order_counter[0]
        order_counter[0] += 1
        event_id = f'event:{order}'
        ev = {
            'id': event_id,
            'type': 'loopBreak',
            'order': order,
            'sourceLine': line,
            'loopId': ctx['loopId'],
            'parentLoopId': ctx['parentLoopId'],
            'loopDepth': ctx['loopDepth'],
            'loopType': ctx['loopType'],
            'loopKind': ctx['loopKind'],
            'entryEventId': ctx['entry_event_id'],
            'iterationIndex': iter_idx,
            'iterationNumber': iter_idx + 1,
            'totalIterations': ctx['total_iterations'],
            'controlTransferType': 'break',
            'controlFlowTargetLoopId': ctx['loopId'],
            'currentVariableState': dict(current_var_values),
            'skippedSourceLines': list(skipped_lines),
            'nextExecutionTarget': 'after_loop',
        }
        loop_var_ref = _build_transfer_loop_var(ctx)
        if loop_var_ref is not None:
            ev['loopVariable'] = loop_var_ref
            if 'value' in loop_var_ref:
                ev['actualIterationValue'] = loop_var_ref['value']
        append_event(ev)

    def loop_continue(ctx, line, skipped_lines):
        iter_idx = ctx['iteration_index']
        ctx['interrupted'] = 'continue'
        ctx['unwinding_control_transfer'] = True
        ctx['last_skipped_lines'] = list(skipped_lines)
        next_target = 'condition_check' if ctx['loopKind'] == 'while' else 'next_iteration'

        order = order_counter[0]
        order_counter[0] += 1
        event_id = f'event:{order}'
        ev = {
            'id': event_id,
            'type': 'loopContinue',
            'order': order,
            'sourceLine': line,
            'loopId': ctx['loopId'],
            'parentLoopId': ctx['parentLoopId'],
            'loopDepth': ctx['loopDepth'],
            'loopType': ctx['loopType'],
            'loopKind': ctx['loopKind'],
            'entryEventId': ctx['entry_event_id'],
            'iterationIndex': iter_idx,
            'iterationNumber': iter_idx + 1,
            'totalIterations': ctx['total_iterations'],
            'controlTransferType': 'continue',
            'controlFlowTargetLoopId': ctx['loopId'],
            'currentVariableState': dict(current_var_values),
            'skippedSourceLines': list(skipped_lines),
            'nextExecutionTarget': next_target,
        }
        loop_var_ref = _build_transfer_loop_var(ctx)
        if loop_var_ref is not None:
            ev['loopVariable'] = loop_var_ref
            if 'value' in loop_var_ref:
                ev['actualIterationValue'] = loop_var_ref['value']
        append_event(ev)

    def record_print_arg(val, source_kind, var_name, expr_str, source_ast_id, arg_index, total_args, line):
        order = order_counter[0]
        order_counter[0] += 1
        event_id = f'event:{order}'

        if arg_index == 0 or current_print_group[0] is None:
            print_group_counter[0] += 1
            current_print_group[0] = f'print:{print_group_counter[0]}'
        print_call_id = current_print_group[0]
        if arg_index >= total_args - 1:
            current_print_group[0] = None

        expr_ref = active_expr_by_ast_id.pop(source_ast_id, None) if source_ast_id else None
        source_expr_id = expr_ref[0] if expr_ref else None
        source_event_id = expr_ref[1] if expr_ref else None

        if source_event_id and source_event_id in event_by_id:
            event_by_id[source_event_id]['parentEventId'] = event_id

        event = {
            'id': event_id,
            'type': 'output',
            'order': order,
            'sourceLine': line,
            'value': val,
            'strValue': str(val),
            'printCallId': print_call_id,
            'argIndex': arg_index,
            'totalArgs': total_args
        }

        if source_kind == 'variable' and var_name is not None:
            event['source'] = {
                'kind': 'variable',
                'id': f'variable:{var_name}',
                'name': var_name
            }
            event['variable'] = {
                'id': f'variable:{var_name}',
                'name': var_name,
                'value': val
            }
        elif source_kind == 'literal':
            event['source'] = {
                'kind': 'literal'
            }
        else:
            source_obj = {'kind': 'expression'}
            if expr_str is not None:
                source_obj['expression'] = expr_str
            if source_expr_id is not None:
                source_obj['expressionId'] = source_expr_id
            event['source'] = source_obj

        append_event(event)
        return val

    stdout_capture = io.StringIO()
    stderr_capture = io.StringIO()
    orig_stdout = sys.stdout
    orig_stderr = sys.stderr
    sys.stdout = stdout_capture
    sys.stderr = stderr_capture

    err_msg = None
    isolated_globals = {
        '__name__': '__main__',
        '__doc__': None,
        '__builtins__': __builtins__,
        '__codelens_record_assign': record_assign,
        '__codelens_record_augassign': record_augassign,
        '__codelens_record_add': record_add,
        '__codelens_record_sub': record_sub,
        '__codelens_record_mult': record_mult,
        '__codelens_record_div': record_div,
        '__codelens_record_compare': record_compare,
        '__codelens_record_chained_compare': record_chained_compare,
        '__codelens_record_boolop': record_boolop,
        '__codelens_record_not': record_not,
        '__codelens_begin_cond': begin_cond,
        '__codelens_cond_test_begin': cond_test_begin,
        '__codelens_eval_cond': eval_cond,
        '__codelens_enter_branch': enter_branch,
        '__codelens_exit_branch': exit_branch,
        '__codelens_end_cond': end_cond,
        '__codelens_begin_loop': begin_loop,
        '__codelens_iter_loop': iter_loop,
        '__codelens_loop_iter_start': loop_iter_start,
        '__codelens_loop_iter_end': loop_iter_end,
        '__codelens_end_loop': end_loop,
        '__codelens_begin_while_loop': begin_while_loop,
        '__codelens_while_cond_begin': while_cond_begin,
        '__codelens_eval_while_cond': eval_while_cond,
        '__codelens_while_iter_start': while_iter_start,
        '__codelens_while_iter_end': while_iter_end,
        '__codelens_end_while_loop': end_while_loop,
        '__codelens_loop_break': loop_break,
        '__codelens_loop_continue': loop_continue,
        '__codelens_record_print_arg': record_print_arg
    }

    try:
        parsed = ast.parse(code_str, '<codelens>', 'exec')
        transformer = CodeLensTransformer(code_str.splitlines())
        transformed = transformer.visit(parsed)
        ast.fix_missing_locations(transformed)
        compiled_code = compile(transformed, '<codelens>', 'exec')
        exec(compiled_code, isolated_globals)
    except Exception:
        err_msg = traceback.format_exc()
    except BaseException:
        err_msg = traceback.format_exc()
    finally:
        sys.stdout = orig_stdout
        sys.stderr = orig_stderr

    return json.dumps({
        'stdout': stdout_capture.getvalue(),
        'stderr': stderr_capture.getvalue(),
        'error': err_msg,
        'events': events
    }, default=str)
`);

      this.fallbackInitializing = false;
      this.setStatus('ready', 'ENGINE READY');
    } catch (e: any) {
      this.fallbackInitializing = false;
      this.setStatus('error', 'ENGINE FAILED: ' + (e.message || String(e)));
    }
  }

  public async run(code: string): Promise<PythonExecutionResult> {
    const id = `run_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    this.setStatus('running', 'EXECUTING...');

    // 1. If Web Worker is available, execute via worker thread
    if (this.worker && this.workerSupported) {
      return new Promise<PythonExecutionResult>((resolve, reject) => {
        this.pendingRuns.set(id, { resolve, reject });
        this.worker!.postMessage({
          type: 'RUN',
          id,
          code,
        });

        // Safety timeout of 15 seconds for heavy execution
        setTimeout(() => {
          if (this.pendingRuns.has(id)) {
            this.pendingRuns.delete(id);
            this.setStatus('error', 'EXECUTION TIMED OUT');
            resolve({
              stdout: '',
              stderr: '',
              error: 'Execution timed out after 15 seconds.',
              events: [],
              executionTimeMs: 15000,
            });
          }
        }, 15000);
      });
    }

    // 2. Otherwise run via fallback in-thread Pyodide
    const startTime = performance.now();
    try {
      if (!this.fallbackPyodide) {
        await this.initFallback();
      }

      const execFn = this.fallbackPyodide.globals.get('__codelens_isolated_exec');
      const jsonResultStr = execFn(code);
      const result = JSON.parse(jsonResultStr);
      const executionTimeMs = Math.max(1, Math.round(performance.now() - startTime));

      if (result.error) {
        this.setStatus('error', 'EXECUTION ERROR');
      } else {
        this.setStatus('success', `SUCCESS (${executionTimeMs}ms)`);
      }

      return {
        stdout: result.stdout || '',
        stderr: result.stderr || '',
        error: result.error || null,
        events: result.events || [],
        executionTimeMs,
      };
    } catch (err: any) {
      const executionTimeMs = Math.max(1, Math.round(performance.now() - startTime));
      this.setStatus('error', 'EXECUTION ERROR');
      return {
        stdout: '',
        stderr: '',
        error: err.message || String(err),
        events: [],
        executionTimeMs,
      };
    }
  }
}

// Export singleton instance
export const pythonRunner = new PythonRunner();
