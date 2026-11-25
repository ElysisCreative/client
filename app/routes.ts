import {
  type RouteConfig,
  route,
  index,
  layout,
} from "@react-router/dev/routes";

export default [
  layout("./layout.tsx", [
    index("./routes/home.tsx"),
    route("biblioteca", "./routes/biblioteca.tsx"),
    route("skins", "./routes/skins.tsx"),
    route("settings", "./routes/settings.tsx"),
    route("instance/:id", "./routes/instance.tsx"),
    route("credits", "./routes/credits.tsx"),
    route("*", "./routes/NotFound.tsx"),
  ]),
] satisfies RouteConfig;
