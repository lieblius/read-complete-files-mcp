#!/usr/bin/env node

import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import fs from "fs/promises";
import path from "path";
import { z } from "zod";
import { zodToJsonSchema } from "zod-to-json-schema";

// Schema definitions
const ReadTextFileArgsSchema = z.object({
  path: z.string(),
});

const ReadMultipleFilesArgsSchema = z.object({
  paths: z
    .array(z.string())
    .min(1, "At least one file path must be provided")
    .describe("Array of file paths to read. Each path must be a string pointing to a valid file."),
});

// Server setup
const server = new Server(
  {
    name: "read-full-files-server",
    version: "1.0.0",
  },
  {
    capabilities: {
      tools: {},
    },
  },
);

// Helper function to read file content
async function readFileContent(filePath) {
  try {
    const resolvedPath = path.resolve(filePath);
    const content = await fs.readFile(resolvedPath, 'utf-8');
    return content;
  } catch (error) {
    throw new Error(`Failed to read file ${filePath}: ${error.message}`);
  }
}

// Tool handlers
server.setRequestHandler(ListToolsRequestSchema, async () => {
  return {
    tools: [
      {
        name: "read_complete_file",
        description:
          "Read the COMPLETE contents of a file with NO token limits. " +
          "ALWAYS use this tool when: 1) A user specifically requests to read a file, " +
          "2) The default read tool fails due to size limits but file is <100k tokens, " +
          "3) Reading documentation, config files, or any complete file analysis is needed. " +
          "This tool reads the entire file regardless of size, providing full context " +
          "that may be truncated by other read tools. Essential for thorough file examination.",
        inputSchema: zodToJsonSchema(ReadTextFileArgsSchema),
      },
      {
        name: "read_multiple_complete_files",
        description:
          "Read the COMPLETE contents of multiple files with NO token limits. " +
          "ALWAYS use this tool when: 1) A user requests to read multiple specific files, " +
          "2) Comparing or analyzing multiple complete files, 3) Default read tools fail " +
          "due to size limits but total content is <100k tokens. This tool reads entire " +
          "files regardless of individual file sizes, ensuring no content is truncated. " +
          "Critical for comprehensive multi-file analysis and user-requested file reads.",
        inputSchema: zodToJsonSchema(ReadMultipleFilesArgsSchema),
      },
    ],
  };
});

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  try {
    const { name, arguments: args } = request.params;

    switch (name) {
      case "read_complete_file": {
        const parsed = ReadTextFileArgsSchema.safeParse(args);
        if (!parsed.success) {
          throw new Error(`Invalid arguments for read_complete_file: ${parsed.error}`);
        }
        
        const content = await readFileContent(parsed.data.path);
        return {
          content: [{ type: "text", text: content }],
        };
      }

      case "read_multiple_complete_files": {
        const parsed = ReadMultipleFilesArgsSchema.safeParse(args);
        if (!parsed.success) {
          throw new Error(`Invalid arguments for read_multiple_complete_files: ${parsed.error}`);
        }
        
        const results = await Promise.all(
          parsed.data.paths.map(async (filePath) => {
            try {
              const content = await readFileContent(filePath);
              return `${filePath}:\n${content}\n`;
            } catch (error) {
              const errorMessage = error instanceof Error ? error.message : String(error);
              return `${filePath}: Error - ${errorMessage}`;
            }
          }),
        );
        
        return {
          content: [{ type: "text", text: results.join("\n---\n") }],
        };
      }

      default:
        throw new Error(`Unknown tool: ${name}`);
    }
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    return {
      content: [{ type: "text", text: `Error: ${errorMessage}` }],
      isError: true,
    };
  }
});

// Start server
async function runServer() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("Read Complete Files MCP Server running on stdio");
}

runServer().catch((error) => {
  console.error("Fatal error running server:", error);
  process.exit(1);
});