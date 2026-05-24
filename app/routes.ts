import {
  type RouteConfig,
  route,
  index,
  layout,
} from "@react-router/dev/routes";

export default [
  layout("./layout.tsx", [
    index("./routes/home.tsx"),
    route("instance/:provider/:id", "./routes/instance.tsx"),
    route("*", "./routes/NotFound.tsx"),
  ]),
] satisfies RouteConfig;
